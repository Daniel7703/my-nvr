# Spec Delta

## ADDED Requirements

### Requirement: 内置快速研判提示词保持精简

内置快速研判提示词 SHALL 在不改变输出 schema 和运行约束的前提下保持紧凑。模板正文 MUST 不超过 2000 个字符，MUST 避免与输出 schema 重复的逐字段校验说明，MUST 保留 `$camera`、`$review_start`、`$zones`、`$people_tracked`、`$frame_times` 和 `$preferred_language` 六个变量，并 MUST 继续要求模型只输出符合 schema 的 JSON。

#### Scenario: 模板长度受限

- **WHEN** 读取内置快速研判提示词模板
- **THEN** 模板正文 MUST 不超过 2000 个字符
- **AND** MUST 仍包含全部六个受支持变量

#### Scenario: 精简后仍保留必要约束

- **WHEN** 检查内置模板内容
- **THEN** 模板 MUST 说明只报告有可见证据的危险行为或现象
- **AND** MUST 说明正常活动不报告
- **AND** MUST 说明输出必须符合结构化 schema
- **AND** MUST 说明 `risk_level` 的 0 无风险、1 可疑行为/现象、2 严重行为/现象三档语义
- **AND** MUST 说明内置模板列举的行为或现象识别后使用 2
- **AND** MUST 避免重复列出仅由 schema 校验的字段规则

#### Scenario: 自定义提示词语义不变

- **WHEN** 相机配置了非空自定义提示词
- **THEN** 系统 MUST 继续完整替换内置模板
- **AND** MUST NOT 因内置模板精简而改变自定义提示词的替换、变量或运行时语义

### Requirement: 内置快速研判提示词与 UI 字段对齐

内置模板 SHALL 明确输出字段在 Review UI 中的用途：`title` 用作核查卡片和告警视频标题，`summary` 用作快速研判弹窗描述，`score` 表示整体紧急程度，`risk_level` 对应 0 无风险、1 可疑行为或现象、2 严重行为或现象。`title` MUST 自包含且不重复 `summary`，`summary` MUST 只补充标题未覆盖的关键信息；`behaviors` MUST 仅作为是否需要人工复核的判定信号和可见证据摘要，合并同类项、按重要性排序，通常 1 到 3 条，确有多个独立危险行为时最多 8 条。内置模板列举的严重行为或现象一旦被识别，`risk_level` MUST 为 2；1 MUST 仅用于未列入该清单、但有可见证据且需要复核的较低严重度危险行为或现象。

#### Scenario: 标题可直接用于 UI

- **WHEN** 模型生成总体标题
- **THEN** 标题 MUST 是可直接展示的完整描述
- **AND** MUST NOT 依赖摘要才能理解
- **AND** MUST NOT 与摘要表达同一信息

#### Scenario: 摘要补充标题

- **WHEN** 模型生成摘要
- **THEN** 摘要 MUST 用一句话补充标题未覆盖的关键信息
- **AND** MUST NOT 逐字重复标题或罗列行为列表

#### Scenario: 风险等级与 UI 标签一致

- **WHEN** 模型输出 `risk_level`
- **THEN** 0 MUST 表示无风险，1 MUST 表示可疑行为/现象，2 MUST 表示严重行为/现象
- **AND** `risk_level` MUST 与 `behaviors` 是否为空及严重程度一致

#### Scenario: 列举行为使用严重等级

- **WHEN** 模型识别出内置模板列举的翻越围栏/闸机、逃票、打斗、摔倒、人群聚集骚乱、着火/烟雾/爆炸、追赶/投掷/破坏或进入限制区域等行为或现象
- **THEN** `risk_level` MUST 为 2
- **AND** MUST NOT 把这行为或现象降为 1 或 0

#### Scenario: 行为列表保持精简

- **WHEN** 帧中存在多个同类或重复的危险行为
- **THEN** 结果 MUST 合并同类项并按重要性排序
- **AND** 行为条目通常为 1 到 3 条
- **AND** 所有达到报告条件的独立危险行为 MUST 保留，且总数 MUST NOT 超过 8 条
- **AND** 每条证据 MUST 简短且只描述可见内容

## MODIFIED Requirements

### Requirement: 危险行为或现象输出语义

快速研判结果 SHALL 包含清晰总体标题 `title`、危险行为或现象列表 `behaviors`、简短 `summary`、0 到 1 的总体分值 `score` 和 0 到 2 的风险等级 `risk_level`。`risk_level` MUST 使用 0 无风险、1 可疑行为/现象、2 严重行为/现象；0 MUST 仅在 `behaviors` 为空时使用，非空时为 1 或 2。`behaviors` MUST NOT 被限制为预定义分类，但 MUST 只包含可能造成人身伤害、财产损失、运营安全风险，或明显违反通行/票务规则的行为或现象；正常活动 MUST NOT 被报告。每个条目 MUST 包含清晰标题、0 到 1 的置信度和简短可见依据；标题 MUST 直接描述可见动作或现象及相关人员、车辆、物体或位置，MUST NOT 使用模糊措辞。`needs_review` MUST 由 `behaviors` 是否非空推导。

#### Scenario: 识别预定义分类以外的危险行为或现象

- **WHEN** 模型在帧中观察到不属于任何内置分类的危险行为或现象，例如追赶、投掷物品、破坏设施、进入限制区域、人群聚集骚乱、着火或爆炸
- **THEN** 结果 MUST 包含该行为或现象的清晰标题、置信度和可见依据
- **AND** MUST NOT 因不在预定义列表而丢弃该行为或现象
- **AND** MUST NOT 把它改写为“疑似异常行为”等模糊描述

#### Scenario: 报告危险现象

- **WHEN** 帧中出现人群聚集骚乱、着火、爆炸等非单一人物动作的危险现象，且有可见证据
- **THEN** 行为列表 MUST 包含该现象的清晰标题、置信度和可见依据
- **AND** 标题 MUST 描述可见现象及位置或涉及对象
- **AND** MUST NOT 要求该现象对应预定义人物动作

#### Scenario: 正常行为不报告

- **WHEN** 帧中只有正常行走、站立、交谈、排队或正常车辆通行等活动
- **THEN** `behaviors` MUST 为空列表
- **AND** MUST NOT 把这些活动报告为危险行为或现象
- **AND** `needs_review` MUST 为假
- **AND** `score` MUST 为 0
- **AND** `risk_level` MUST 为 0

#### Scenario: 风险等级使用三档语义

- **WHEN** 模型输出 `risk_level`
- **THEN** 0 MUST 表示无风险，1 MUST 表示可疑行为/现象，2 MUST 表示严重行为/现象
- **AND** 0 MUST 仅在 `behaviors` 为空时使用
- **AND** 内置模板列举的行为或现象一旦被识别 MUST 使用 2
- **AND** 未列入内置模板严重示例清单、但有可见证据且需要人工复核的较低严重度危险行为或现象 MUST 使用 1

#### Scenario: 标题清晰直接

- **WHEN** 结果包含总体标题或条目标题
- **THEN** 标题 MUST 描述可见动作或现象及相关人员、车辆、物体或位置
- **AND** 标题 MUST NOT 使用 `possible`、`suspected`、`abnormal`、`anomaly`、`unusual`、`疑似`、`异常`、`可疑` 等模糊前缀或空洞分类
- **AND** 标题 MUST NOT 断言身份、动机或法律责任

#### Scenario: 多个危险行为或现象

- **WHEN** 帧中同时存在多个有可见证据的危险行为或现象
- **THEN** 行为列表 MUST 包含每个达到报告条件的危险行为或现象
- **AND** 每个条目 MUST 分别包含标题、置信度和依据
- **AND** MUST NOT 为凑数报告没有可见证据或属于正常活动的条目

#### Scenario: 危险结果包含分值与风险等级

- **WHEN** 快速研判成功且至少有一个危险行为或现象
- **THEN** `score` MUST 在 0 到 1 之间并反映总体判断的可信度
- **AND** `risk_level` MUST 为 1 或 2
- **AND** `risk_level` MUST 与行为严重程度一致，MUST NOT 把需要复核的结果标为无风险
- **AND** 内置模板列举的行为或现象 MUST 使用 2

#### Scenario: 成功结果持久化分值与风险等级

- **WHEN** 快速研判成功且模型返回合法的 `score` 和 `risk_level`
- **THEN** 存储的快速研判结果 MUST 包含 `score` 和 `risk_level`
- **AND** 存储值 MUST 与模型返回并校验通过的值一致
- **AND** `behaviors` 为空时 MUST 存储 `score` 0 和 `risk_level` 0

#### Scenario: 可疑行为使用较低等级

- **WHEN** 模型报告一个未列入内置模板严重示例清单、但有可见证据且需要人工复核的较低严重度危险行为或现象
- **THEN** `risk_level` MUST 为 1
- **AND** MUST NOT 把它标为 0

#### Scenario: 没有危险行为或现象

- **WHEN** 帧中没有危险行为或现象，或只有正常活动
- **THEN** `behaviors` MUST 为空列表
- **AND** `needs_review` MUST 为假
- **AND** 总体标题 MUST 明确表示未观察到危险行为或现象
- **AND** MUST NOT 产生快速研判警报、通知或视频顶部标题
- **AND** MUST NOT 伪造行为或夸大风险

#### Scenario: 非法或矛盾输出

- **WHEN** 模型输出缺少标题、行为列表、摘要、分值或风险等级，标题为空，置信度或分值越界，风险等级不在 0 到 2 之间，行为缺少依据，或风险等级与行为列表矛盾
- **THEN** 系统 MUST 把结果按非法响应处理
- **AND** MUST NOT 展示部分行为结果

### Requirement: 快速研判弹窗与 GenAI 摘要弹窗一致

快速行为研判结果弹窗 SHALL 采用与 GenAI 摘要弹窗相同的容器选择、内容间距、标题层级和标签/值排版；桌面端使用对话框，移动端使用抽屉。成功结果 MUST 只展示标题、描述、分值和风险等级四个字段，分别对应快速研判标题、摘要、`score` 百分比和 `risk_level` 本地化文案。风险等级文案 MUST 使用快速研判专属的 0 无风险、1 可疑行为或现象、2 严重行为或现象本地化文案，MUST NOT 复用完整摘要弹窗的“正常 / 需要复核 / 安全隐患”文案。描述或分值缺失时 MUST 使用兼容回退。非成功结果 MUST 展示状态和可读说明，存在已知原因时 MUST 展示原因。弹窗 MAY 在字段之外保留范围提示和帧信息，但 MUST NOT 改变 Review 的严重级别、未核查计数或列表数量。

#### Scenario: 桌面端布局一致

- **WHEN** 桌面用户打开快速研判结果弹窗
- **THEN** 弹窗 MUST 使用与 GenAI 摘要弹窗相同的对话框容器、圆角、内边距和内容间距
- **AND** 标题和标签 MUST 使用相同的字号与颜色层级
- **AND** 标签值 MUST 以相同的标签在上、值在下的方式呈现

#### Scenario: 移动端布局一致

- **WHEN** 移动用户打开快速研判结果弹窗
- **THEN** 弹窗 MUST 使用与 GenAI 摘要弹窗相同的抽屉容器和移动端内边距
- **AND** 内容 MUST 不因屏幕变窄而溢出或遮挡

#### Scenario: 成功结果完整展示

- **WHEN** 快速研判结果为成功
- **THEN** 弹窗 MUST 展示标题、描述、分值和风险等级
- **AND** 标题 MUST 使用快速研判总体标题
- **AND** 描述 MUST 使用快速研判摘要
- **AND** 分值 MUST 按百分比展示
- **AND** 风险等级 MUST 使用当前界面语言的无风险、可疑行为或现象或严重行为或现象文案
- **AND** MUST NOT 把状态、行为列表或证据渲染为额外字段

#### Scenario: 分值格式

- **WHEN** 成功结果显示分值
- **THEN** 分值 MUST 以 `score * 100` 四舍五入后的整数百分比展示
- **AND** `score` 为 0 时 MUST 显示 `0%`

#### Scenario: 没有危险行为或现象

- **WHEN** 快速研判成功且危险行为或现象列表为空
- **THEN** 弹窗 MUST 展示表示未观察到危险行为或现象的标题和描述
- **AND** 分值 MUST 显示 `0%`
- **AND** 风险等级 MUST 显示无风险
- **AND** MUST NOT 使用告警样式

#### Scenario: 失败结果完整展示

- **WHEN** 快速研判结果为超时、失败、不可用或跳过
- **THEN** 弹窗 MUST 展示对应状态和可读说明
- **AND** 存在已知原因时 MUST 展示原因
- **AND** 弹窗 MUST 不展示部分字段或伪造分值

#### Scenario: 打开弹窗不改变 Review

- **WHEN** 用户打开并关闭快速研判结果弹窗
- **THEN** Review 的严重级别、核查状态和列表数量 MUST 保持不变
- **AND** MUST NOT 发送标记已核查请求
