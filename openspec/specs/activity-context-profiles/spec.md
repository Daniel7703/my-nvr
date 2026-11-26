# activity-context-profiles Specification

## Purpose

规定 GenAI review 分析所使用的活动上下文如何按场景命名、选择与解析，使同一套部署可以针对住宅室外、室内办公、室内家居、零售、停车场、仓库等不同场景使用各自贴合的活动判定口径，同时保留用自由文本覆盖的能力。
## Requirements
### Requirement: 活动上下文可按名字选择

系统 SHALL 提供一组内置场景模板，并允许配置用模板名选择其中之一，用于生成 review 分析的活动上下文。

#### Scenario: 选择内置模板

- **WHEN** 配置中把活动上下文设为某个内置模板名，例如 `indoor_office`
- **THEN** 该相机的 review 分析 MUST 使用室内办公模板的正文作为活动上下文
- **AND** 运行时配置接口返回的取值 MUST 是模板名而不是展开后的长文本

#### Scenario: 未选择模板

- **WHEN** 配置中没有设置活动上下文
- **THEN** 系统 MUST 使用住宅室外模板
- **AND** 注入 prompt 的正文 MUST 与引入模板库之前的默认文本完全一致

#### Scenario: 每个内置模板都可用

- **WHEN** 配置依次选用 `residential_exterior`、`indoor_office`、`indoor_home`、`retail`、`parking_lot`、`warehouse`、`generic`
- **THEN** 每次加载 MUST 成功
- **AND** 每个模板的正文 MUST 非空

### Requirement: 自由文本覆盖优先于模板

系统 SHALL 允许直接用自由文本指定活动上下文，并在两者同时存在时以自由文本为准。

#### Scenario: 同时配置模板与自由文本

- **WHEN** 活动上下文模板设为 `indoor_office`，同时提供了自由文本
- **THEN** review 分析 MUST 使用自由文本
- **AND** 模板取值 MUST 被忽略

#### Scenario: 仅提供自由文本

- **WHEN** 只提供了自由文本而没有选择模板
- **THEN** review 分析 MUST 使用该自由文本
- **AND** 系统 MUST NOT 回退到任何内置模板

### Requirement: 自定义模板可注册

系统 SHALL 允许在配置中定义自定义模板，并以与内置模板相同的方式按名字选用。

#### Scenario: 使用自定义模板

- **WHEN** 配置中定义了名为 `workshop` 的自定义模板，并把活动上下文设为 `workshop`
- **THEN** review 分析 MUST 使用该自定义模板的正文

#### Scenario: 自定义模板与内置模板重名

- **WHEN** 自定义模板使用了某个内置模板的名字
- **THEN** 内置模板 MUST 优先生效
- **AND** 该自定义模板 MUST NOT 覆盖内置内容

### Requirement: 无法解析的模板名在启动时报错

系统 SHALL 在配置加载阶段拒绝无法解析的活动上下文名字，并在错误信息中列出可用模板名。

#### Scenario: 拼错的模板名

- **WHEN** 活动上下文被设为 `indoor_offce` 且既不是内置模板也不是已注册的自定义模板
- **THEN** 配置加载 MUST 失败
- **AND** 错误信息 MUST 包含该名字与可用模板名列表

#### Scenario: 自由文本不受校验限制

- **WHEN** 活动上下文以自由文本提供
- **THEN** 系统 MUST NOT 对该文本做模板名校验
- **AND** 配置加载 MUST 成功

### Requirement: 模板默认关注点按需生效

系统 SHALL 为各场景模板提供默认关注点，并仅在用户未显式配置关注点时使用。

#### Scenario: 用户未配置关注点

- **WHEN** 选择的模板带有默认关注点且用户没有配置任何关注点
- **THEN** review 分析 MUST 使用该模板的默认关注点
- **AND** 结构化输出 MUST 包含用于报告这些关注点的字段

#### Scenario: 用户已配置关注点

- **WHEN** 用户显式配置了关注点
- **THEN** review 分析 MUST 只使用用户配置的关注点
- **AND** MUST NOT 追加模板的默认关注点

#### Scenario: 模板没有默认关注点

- **WHEN** 所选模板的默认关注点为空且用户也没有配置关注点
- **THEN** 结构化输出 MUST NOT 包含用于报告关注点的字段
- **AND** 其余分析字段 MUST 保持可用

### Requirement: 地铁站场景模板可用

系统 SHALL 提供名为 `subway_station` 的内置活动上下文模板，其正文与默认关注点覆盖站台和轨道相关的风险维度。

#### Scenario: 选择地铁站模板

- **WHEN** 配置 `activity_context: subway_station`
- **THEN** 注入 prompt 的正文 MUST 包含站台候车、站台边缘或轨道侵入、闭站后滞留等地铁站判定维度
- **AND** 运行时配置接口 MUST 返回模板名 `subway_station` 而不是展开后的长文本

#### Scenario: 地铁站模板的默认关注点

- **WHEN** 该场景未配置 `additional_concerns`
- **THEN** 结构化输出 MUST 能够报告额外关注点
- **AND** 默认关注点 MUST 覆盖轨道侵入、闭站滞留、遗留物、进入限制区域四类

#### Scenario: 模板库包含全部场景

- **WHEN** 列举可用模板名
- **THEN** 结果 MUST 同时包含 `residential_exterior`、`indoor_office`、`indoor_home`、`retail`、`parking_lot`、`warehouse`、`subway_station`、`generic`

#### Scenario: 其他模板不受影响

- **WHEN** 未显式选择活动上下文
- **THEN** 系统 MUST 继续使用 `residential_exterior`
- **AND** 注入正文 MUST 与引入地铁站模板之前完全一致

### Requirement: 活动上下文以列表选择方式配置

系统 SHALL 在配置界面把活动上下文呈现为单选列表，选项由内置模板、当前表单中已定义的自定义模板（包括尚未保存的名字）以及当前已保存的取值组成。

#### Scenario: 内置模板可直接选择

- **WHEN** 用户打开 review 的 GenAI 配置分区
- **THEN** 活动上下文字段 MUST 以下拉列表呈现
- **AND** 选项 MUST 包含全部内置模板
- **AND** MUST NOT 出现先选类型再填值的组合控件，也 MUST NOT 提供自由文本输入

#### Scenario: 新增自定义模板名立即出现在选项中

- **WHEN** 用户在活动上下文模板字段中新增名为 `lobby` 的条目，且尚未保存该分区
- **THEN** 活动上下文下拉的选项 MUST 立即包含 `lobby`
- **AND** 用户 MUST 能在保存前选中 `lobby`
- **AND** 随后保存 MUST 成功，且 MUST NOT 报"取值不在允许范围内"

#### Scenario: 删除自定义模板名后从选项中移除

- **WHEN** 用户删除一个尚未保存的模板条目
- **THEN** 该名字 MUST 从下拉选项中移除
- **AND** 如果它仍是当前取值，则 MUST 继续作为选项保留，以免表单显示空白

#### Scenario: 自定义模板保存后仍然可选

- **WHEN** 用户保存了包含 `lobby` 模板的分区并重新打开
- **THEN** 活动上下文选项 MUST 仍包含 `lobby`
- **AND** 选择 `lobby` 并保存 MUST 成功

#### Scenario: 保留既有取值

- **WHEN** 已保存的活动上下文是一个当前模板列表中没有的名字
- **THEN** 该值 MUST 仍然出现在选项中
- **AND** 表单 MUST NOT 静默改写该值

#### Scenario: 没有自定义模板

- **WHEN** 配置里没有定义任何自定义模板
- **THEN** 选项 MUST 只包含内置模板与当前已保存的取值
- **AND** 当前值对应的选项 MUST 处于选中状态

#### Scenario: 相机级配置与全局一致

- **WHEN** 用户在某个相机的 review 配置中打开活动上下文字段
- **THEN** 选项 MUST 包含内置模板与该相机可见的自定义模板
- **AND** 选择结果 MUST 只影响该相机的配置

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

### Requirement: 活动上下文模板内容在配置界面可见

配置界面 MUST 在活动上下文选择器旁展示当前选中模板实际使用的提示词文本与默认关注事项。展示内容 MUST 来自后端模板定义，不得在前端复制或改写模板正文；切换选择时 MUST 立即更新，且无需先保存。预览为只读，MUST NOT 修改表单数据或已保存的配置。

#### Scenario: 选中内置模板后显示提示词

- **WHEN** 用户在配置界面选择任一内置活动上下文模板
- **THEN** 选择器下方显示该模板的名称、提示词正文与默认关注事项
- **AND** 显示内容与 `frigate/activity_contexts.py` 中该模板的常量一致

#### Scenario: 选中自定义模板后显示自定义提示词

- **WHEN** 用户选择 `activity_context_templates` 中定义的自定义模板名
- **THEN** 预览显示该自定义条目填写的提示词文本

#### Scenario: 引用未定义的自定义模板名

- **WHEN** 当前 `activity_context` 的取值既不是内置模板名，也不在 `activity_context_templates` 中
- **THEN** 预览提示该名字尚未定义提示词，而不是显示空白

#### Scenario: 自定义提示词覆盖模板正文

- **WHEN** `activity_context_prompt` 非空
- **THEN** 预览说明该自定义提示词优先生效，模板正文不会直接发送给生成式 AI
- **AND** 已保存的 `activity_context_prompt` 取值保持不变

#### Scenario: 切换模板实时更新

- **WHEN** 用户在下拉中改选另一个模板但尚未保存
- **THEN** 预览立即显示新模板的内容

#### Scenario: 未选择活动上下文

- **WHEN** `activity_context` 为空
- **THEN** 预览不展示模板内容

#### Scenario: 读取模板目录需要身份认证

- **WHEN** 未认证的客户端请求 `GET /api/genai/activity_contexts`
- **THEN** 请求被拒绝，不返回模板内容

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

