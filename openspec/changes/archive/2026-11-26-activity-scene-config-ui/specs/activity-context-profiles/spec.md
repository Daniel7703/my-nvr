## ADDED Requirements

### Requirement: 配置界面用场景术语命名活动场景字段

配置界面 SHALL 把 `review.genai.activity_context` 显示为「活动场景」，把 `review.genai.activity_context_templates` 显示为「自定义活动场景」，并把自定义条目中的名称输入与提示词输入分别标注为「场景名」与「上下文提示词」。这些改动只影响界面文案，SHALL NOT 改变配置键、取值格式、校验规则或已保存的配置。

#### Scenario: 中文界面显示新的字段名

- **WHEN** 界面语言为简体中文并打开 review 的 GenAI 配置分区
- **THEN** `activity_context` 字段的标签 MUST 显示为「活动场景」
- **AND** `activity_context_templates` 字段的标签 MUST 显示为「自定义活动场景」
- **AND** MUST NOT 再显示「活动上下文」或「活动上下文模板」作为这两个字段的标签

#### Scenario: 自定义条目标注场景名与提示词

- **WHEN** 用户查看「自定义活动场景」中的任意一个条目
- **THEN** 名称输入的标签 MUST 显示为「场景名」
- **AND** 提示词输入的标签 MUST 显示为「上下文提示词」
- **AND** MUST NOT 显示通用的「键」或「值」作为这两个输入的标签

#### Scenario: 英文界面显示对应英文文案

- **WHEN** 界面语言为英文
- **THEN** 两个字段的标签 MUST 显示为 "Activity scene" 与 "Custom activity scenes"
- **AND** 自定义条目的标签 MUST 显示为 "Scene name" 与 "Context prompt"

#### Scenario: 配置键保持不变

- **WHEN** 用户在界面中保存 review 的 GenAI 配置
- **THEN** 写入配置的键 MUST 仍为 `activity_context`、`activity_context_templates`、`activity_context_prompt`
- **AND** MUST NOT 因为显示名改动而写入新的配置键

#### Scenario: 活动上下文提示保持原名称

- **WHEN** 用户查看提示词覆盖字段
- **THEN** 该字段的标签 MUST 仍为「活动上下文提示」
- **AND** 其取值与优先级 MUST 保持不变

### Requirement: 自定义活动场景编辑器按卡片排版

配置界面 SHALL 把每个自定义活动场景渲染为独立的竖排卡片：场景名输入在上，上下文提示词文本框在下；提示词文本框 MUST 占满卡片宽度且默认高度为 8 行，卡片 MUST 使用与「活动场景」提示词预览一致的外观，以便长提示词可以完整阅读和编辑。

#### Scenario: 单条场景按竖排卡片呈现

- **WHEN** 用户查看「自定义活动场景」中的一个条目
- **THEN** 该条目 MUST 渲染为单独卡片，场景名在上、上下文提示词在下
- **AND** 场景名输入 MUST NOT 与提示词文本框左右并排

#### Scenario: 提示词文本框占满整行且为 8 行

- **WHEN** 用户查看或编辑任意一条自定义活动场景的提示词
- **THEN** 该文本框的宽度 MUST 占满卡片内容区
- **AND** 其初始可见高度 MUST 为 8 行文本

#### Scenario: 卡片外观与提示词预览一致

- **WHEN** 同一个配置分区里同时存在「活动场景」的只读提示词预览与自定义场景卡片
- **THEN** 两者的卡片容器 MUST 使用一致的背景、圆角与内边距样式
- **AND** 提示词区域 MUST 使用整宽布局

#### Scenario: 多条场景互不影响

- **WHEN** 配置中存在多条自定义活动场景
- **THEN** 每条 MUST 渲染为各自独立的卡片
- **AND** 编辑其中一条的提示词 MUST NOT 改动其他条目的内容

#### Scenario: 新增与删除条目

- **WHEN** 用户新增或删除一条自定义活动场景
- **THEN** 界面 MUST 分别为该条目增加或移除一整张卡片
- **AND** 其余条目的内容 MUST 保持原样

### Requirement: GenAI 配置字段按场景阅读顺序排列

配置界面 SHALL 把「额外关注事项」排在「活动上下文提示」之后，使「活动场景」「自定义活动场景」「活动上下文提示」「额外关注事项」连续出现，同时保持其他字段原有的相对顺序。

#### Scenario: 额外关注事项位于提示词之后

- **WHEN** 用户打开 review 的 GenAI 配置分区
- **THEN** 「额外关注事项」字段 MUST 紧跟在「活动上下文提示」字段之后
- **AND** MUST NOT 出现在自定义活动场景或活动上下文提示之前

#### Scenario: 其他字段顺序不变

- **WHEN** 用户浏览 GenAI 配置分区的其他字段
- **THEN** 这些字段 MUST 保持改动前的相对顺序
- **AND** 已隐藏的字段 MUST 继续隐藏

#### Scenario: 全局与相机配置顺序一致

- **WHEN** 用户分别打开全局配置与某个相机的 review 配置
- **THEN** 两个层级的 GenAI 字段 MUST 使用同一排列顺序

## MODIFIED Requirements

### Requirement: 活动上下文相关文案随界面语言本地化

系统 SHALL 通过配置翻译机制提供「活动场景」「自定义活动场景」「活动上下文提示」三个字段的标签和描述，以及自定义条目中「场景名」「上下文提示词」两个输入标签，并在配置界面按当前界面语言显示。

#### Scenario: 中文界面显示中文文案

- **WHEN** 界面语言为简体中文
- **THEN** 三个字段的标签与描述 MUST 显示为中文
- **AND** 自定义条目的输入标签 MUST 显示为中文
- **AND** MUST NOT 回退成英文

#### Scenario: 英文界面文案不固化模板清单

- **WHEN** 界面语言为英文
- **THEN** 三个字段的文案 MUST 来自英文翻译文件
- **AND** 描述 MUST NOT 枚举模板名清单，以免模板库变化后文案与实际选项不一致

#### Scenario: 内置模板名本地化

- **WHEN** 界面语言为简体中文
- **THEN** 列表中的每个内置模板名 MUST 显示对应的中文名称

#### Scenario: 自定义模板名原样显示

- **WHEN** 列表中的选项来自用户定义的自定义模板
- **THEN** 该项 MUST 显示用户定义的原名
- **AND** MUST NOT 显示缺失翻译时的占位文案
