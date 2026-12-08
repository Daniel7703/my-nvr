# Spec Delta

## ADDED Requirements

### Requirement: 自定义快速研判提示词

快速行为研判 SHALL 支持相机级可选的自定义提示词模板。模板非空时 MUST 完整替换内置提示词，仅保留结构化输出 schema、请求超时、关闭 thinking 和禁用 SDK 自动重试等运行时约束；模板为空或仅含空白时 MUST 使用内置提示词。自定义模板 SHALL 支持内置模板相同的变量替换，未知变量 MUST 保持原样，且自定义提示词 MUST 只影响保存后的后续尝试。

#### Scenario: 自定义模板完整替换内置模板

- **WHEN** 相机配置了非空的自定义快速研判提示词
- **THEN** 系统 MUST 只把该模板作为本次请求的提示词内容
- **AND** MUST NOT 再追加内置行为定义、内置规则或内置序列说明

#### Scenario: 变量替换

- **WHEN** 自定义模板包含摄像头、Review 开始时间、区域、人数、帧时间或首选语言变量
- **THEN** 系统 MUST 在发送前用当前 Review 的实际值替换这些变量
- **AND** 未识别的变量 MUST 保持原样，不得导致请求失败

#### Scenario: 空值回退内置提示词

- **WHEN** 自定义提示词为空、仅含空白或未配置
- **THEN** 系统 MUST 使用内置快速研判提示词
- **AND** 本次请求的行为 MUST 与未引入自定义提示词时一致

#### Scenario: 结构化输出仍然强制

- **WHEN** 自定义提示词没有要求 JSON 输出或遗漏标题、行为列表或依据说明
- **THEN** 系统 MUST 继续发送包含标题、行为列表和摘要的结构化输出 schema
- **AND** 模型返回不符合 schema 时 MUST 按非法响应处理，不得展示部分结果

#### Scenario: 只影响后续尝试

- **WHEN** 用户在 Review 已有快速研判结果后修改并保存自定义提示词
- **THEN** 已有结果 MUST 保持不变
- **AND** 系统 MUST NOT 自动重跑当前 Review

#### Scenario: 调试保存使用实际提示词

- **WHEN** 相机启用调试保存且本次请求使用自定义提示词
- **THEN** 保存的提示词文件 MUST 包含变量替换后的实际发送内容
- **AND** MUST NOT 保存未使用的内置模板

### Requirement: 内置快速研判提示词模板可读取

系统 SHALL 提供只读接口返回内置快速研判提示词模板和受支持变量列表，供配置界面展示。接口 MUST 只返回静态模板和变量说明，MUST NOT 返回相机配置、Review 数据、模型凭据或其他敏感信息。接口返回的模板 MUST 与后端实际使用的内置模板一致，模板内容 MUST 要求危险行为或现象识别，明确正常活动不报告，并把示例说明为非穷尽参考。

#### Scenario: 已认证用户读取模板

- **WHEN** 已认证用户请求内置快速研判提示词
- **THEN** 系统 MUST 返回模板文本和受支持变量列表
- **AND** 返回的模板 MUST 与后端内置模板完全一致

#### Scenario: 未认证请求被拒绝

- **WHEN** 未认证用户请求内置快速研判提示词
- **THEN** 系统 MUST 拒绝请求
- **AND** MUST NOT 返回模板内容

#### Scenario: 模板不包含运行时数据

- **WHEN** 接口返回内置模板
- **THEN** 响应 MUST NOT 包含任何具体相机名、Review 时间、区域、人数或帧数据
- **AND** 动态内容 MUST 只以变量形式出现

#### Scenario: 模板体现危险行为或现象识别

- **WHEN** 配置界面展示内置模板
- **THEN** 模板 MUST 说明只报告危险行为或现象，不限于固定分类
- **AND** 模板 MUST 把翻越围栏、逃票、打架、摔倒、人群聚集骚乱、着火、爆炸等说明为非穷尽示例
- **AND** 模板 MUST 说明正常行走、站立、交谈、排队、正常车辆通行等正常活动不得报告
- **AND** 模板 MUST 要求直接、具体的标题并禁止模糊标题前缀

### Requirement: 危险行为或现象输出语义

快速研判结果 SHALL 包含清晰的总体标题 `title`、危险行为或现象列表 `behaviors` 和简短 `summary`。`behaviors` MUST NOT 被限制为预定义行为分类，但 MUST 只包含可能造成人身伤害、财产损失、运营安全风险，或明显违反通行/票务规则的行为或现象。正常行走、站立、交谈、排队、正常车辆通行等正常活动 MUST NOT 被报告。每个条目 MUST 包含清晰标题 `title`、0 到 1 的置信度 `confidence` 和不含推断的简短可见依据 `evidence`，`needs_review` MUST 由 `behaviors` 是否非空推导。总体标题和条目标题 MUST 直接描述可见动作、现象及相关人员、车辆、物体或位置，MUST NOT 使用 `possible`、`suspected`、`abnormal`、`anomaly`、`unusual`、`疑似`、`异常`、`可疑` 等模糊措辞。展示层 MUST 在标题附近明确标注需要人工复核，MUST NOT 把结果表述为已确认事件、已识别身份、动机或法律责任。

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

#### Scenario: 标题清晰直接

- **WHEN** 结果包含总体标题或条目标题
- **THEN** 标题 MUST 描述可见动作或现象及相关人员、车辆、物体或位置
- **AND** 标题 MUST NOT 使用模糊前缀或空洞分类
- **AND** 标题 MUST NOT 断言身份、动机或法律责任

#### Scenario: 多个危险行为或现象

- **WHEN** 帧中同时存在多个有可见证据的危险行为或现象
- **THEN** 行为列表 MUST 包含每个达到报告条件的危险行为或现象
- **AND** 每个条目 MUST 分别包含标题、置信度和依据
- **AND** MUST NOT 为凑数报告没有可见证据或属于正常活动的条目

#### Scenario: 没有危险行为或现象

- **WHEN** 帧中没有危险行为或现象，或只有正常活动
- **THEN** `behaviors` MUST 为空列表
- **AND** `needs_review` MUST 为假
- **AND** 总体标题 MUST 明确表示未观察到危险行为或现象
- **AND** MUST NOT 产生快速研判警报、通知或视频顶部标题
- **AND** MUST NOT 伪造行为或夸大风险

#### Scenario: 非法或矛盾输出

- **WHEN** 模型输出缺少标题、行为列表或摘要，标题为空，置信度越界，行为缺少依据，或 `needs_review` 与行为列表不一致
- **THEN** 系统 MUST 把结果按非法响应处理
- **AND** MUST NOT 展示部分行为结果

### Requirement: 快速研判弹窗与 GenAI 摘要弹窗一致

快速行为研判结果弹窗 SHALL 采用与 GenAI 摘要弹窗相同的容器选择、内容间距、标题层级和标签/值排版；桌面端使用对话框，移动端使用抽屉。弹窗 MUST 保留快速研判状态、总体标题、摘要、危险行为或现象列表、依据、失败说明、范围提示和帧信息，且 MUST NOT 改变 Review 的严重级别、未核查计数或列表数量。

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
- **THEN** 弹窗 MUST 展示状态、总体标题、摘要和危险行为或现象列表
- **AND** 每个条目 MUST 展示清晰标题、置信度和可见依据
- **AND** 弹窗 MUST 继续展示需要人工复核的范围提示

#### Scenario: 没有危险行为或现象

- **WHEN** 快速研判成功且危险行为或现象列表为空
- **THEN** 弹窗 MUST 展示表示未观察到危险行为或现象的总体标题和摘要
- **AND** MUST NOT 渲染任何行为条目、伪造行为或使用告警样式

#### Scenario: 失败结果完整展示

- **WHEN** 快速研判结果为超时、失败、不可用或跳过
- **THEN** 弹窗 MUST 展示对应状态和可读说明
- **AND** 存在已知原因时 MUST 展示原因
- **AND** 弹窗 MUST 不展示部分行为结果

#### Scenario: 打开弹窗不改变 Review

- **WHEN** 用户打开并关闭快速研判结果弹窗
- **THEN** Review 的严重级别、核查状态和列表数量 MUST 保持不变
- **AND** MUST NOT 发送标记已核查请求

### Requirement: 快速研判标题展示

当警报视频对应的 Review 存在成功的快速研判结果、结果 `needs_review` 为真且包含可展示标题时，系统 SHALL 在视频顶部以与完整 GenAI 摘要标题一致的定位、尺寸、圆角和配色展示该标题。存在完整摘要标题时 MUST 只展示完整摘要标题，MUST NOT 同时展示两个顶部标题。标题 MUST 可点击并打开快速研判弹窗。失败、超时、不可用、跳过、没有可用标题或 `needs_review` 为假的结果 MUST NOT 展示顶部标题。展示标题 MUST NOT 改变 Review 的严重级别、核查状态、列表数量或播放位置。

#### Scenario: 成功结果展示标题

- **WHEN** 用户打开存在成功快速研判结果且包含总体标题的警报视频
- **THEN** 视频顶部 MUST 展示该总体标题
- **AND** 标题的定位、尺寸、圆角和配色 MUST 与完整 GenAI 摘要标题一致
- **AND** 标题 MUST 直接描述识别出的危险行为或现象，不得使用模糊标题前缀

#### Scenario: 正常行为不展示标题

- **WHEN** 快速研判成功且 `needs_review` 为假，例如只有正常活动
- **THEN** 视频顶部 MUST NOT 展示快速研判标题
- **AND** MUST NOT 产生快速研判通知或警报

#### Scenario: 完整摘要标题优先

- **WHEN** 同一 Review 同时存在完整摘要标题和快速研判标题
- **THEN** 视频顶部 MUST 只展示完整摘要标题
- **AND** MUST NOT 同时显示两个标题或让标题重叠

#### Scenario: 失败状态不展示标题

- **WHEN** 快速研判结果为超时、失败、不可用或跳过
- **THEN** 视频顶部 MUST NOT 展示快速研判标题
- **AND** 其他完整摘要标题和视频控件 MUST 保持正常

#### Scenario: 点击标题打开弹窗

- **WHEN** 用户点击视频顶部的快速研判标题
- **THEN** 桌面端 MUST 打开快速研判对话框
- **AND** 移动端 MUST 打开快速研判抽屉
- **AND** 弹窗内容 MUST 与通过快速研判徽标打开时一致

#### Scenario: 历史结果标题回退

- **WHEN** 历史快速研判结果缺少总体标题但包含摘要或已检测行为
- **THEN** 视频顶部 MAY 使用摘要或首个已检测行为的本地化标题作为回退
- **AND** 没有可用标题时 MUST NOT 展示顶部标题

#### Scenario: 展示不改变 Review

- **WHEN** 视频顶部展示快速研判标题
- **THEN** Review 的严重级别、核查状态、列表数量和当前播放位置 MUST 保持不变

### Requirement: 历史快速研判结果兼容展示

前端 SHALL 同时兼容新的危险行为或现象 `behaviors` 列表和已存储的四字段结果（`possible_fall`、`possible_fight`、`possible_climb`、`possible_fare_evasion`）。读取旧结果时 MUST 把每个 `detected` 为真的字段转换为一个行为条目，使用本地化的清晰行为标题、置信度和依据；缺失字段 MUST 按未检测处理，MUST NOT 报错或推断行为发生。旧结果缺少总体 `title` 时 MUST 使用 `summary` 或首个已检测行为标题作为回退；没有可用标题时 MUST NOT 展示顶部标题。新结果 MUST 只依赖危险行为或现象 `behaviors` 列表，MUST NOT 要求固定四字段。

#### Scenario: 展示旧四字段结果

- **WHEN** Review 中的快速研判结果只包含 `possible_fall`、`possible_fight`、`possible_climb`、`possible_fare_evasion` 四字段
- **THEN** 弹窗 MUST 正常展示每个已检测行为的本地化标题、置信度和依据
- **AND** 缺失字段 MUST 按未检测处理
- **AND** 页面 MUST NOT 抛出错误

#### Scenario: 旧结果全部未检测

- **WHEN** 旧四字段结果中所有 `detected` 都为假
- **THEN** 弹窗 MUST 展示未观察到危险行为或现象的说明
- **AND** `needs_review` MUST 按假处理
- **AND** MUST NOT 渲染检测到的行为条目
- **AND** MUST NOT 产生快速研判通知、警报或视频顶部标题

#### Scenario: 新结果使用危险行为或现象列表

- **WHEN** 快速研判成功并保存新结果
- **THEN** 结果 MUST 包含总体标题、危险行为或现象列表和摘要
- **AND** 前端 MUST 按列表逐项展示行为标题、置信度和依据
- **AND** MUST NOT 假定行为名称来自固定四字段

#### Scenario: 旧结果标题回退

- **WHEN** 旧四字段结果缺少总体标题
- **THEN** 前端 MUST 使用摘要或首个已检测行为标题作为回退标题
- **AND** 没有可用标题时 MUST NOT 展示视频顶部标题

## MODIFIED Requirements

### Requirement: 快速结果展示与通知

系统 SHALL 在 Review 时间线和详情中展示快速研判的清晰标题和危险行为或现象列表，使用需要人工复核的文案，并与已确认事件和完整摘要区分。正常活动 MUST NOT 产生快速研判警报、通知、需要复核状态或视频顶部标题。通知 SHALL 为可选功能，仅在相机启用快速研判通知、Review severity 为 alert 且 `needs_review` 为真时发送；通知 MUST 复用现有通知渠道和冷却规则，标题 MUST 使用快速研判总体标题，MUST NOT 拼接固定行为名称或使用 `Possible ... detected` 模板。

#### Scenario: 时间线和详情展示

- **WHEN** Review 存在成功的快速研判结果
- **THEN** 时间线和详情 MUST 显示其清晰标题和危险行为或现象列表
- **AND** 每个条目 MUST 显示标题、置信度和依据
- **AND** 文案 MUST 明确需要人工复核

#### Scenario: 正常行为不产生警报

- **WHEN** 快速研判成功且只有正常活动，`behaviors` 为空列表
- **THEN** 系统 MUST NOT 发送快速研判通知、展示视频顶部标题或把 Review 标记为需要复核
- **AND** MAY 在时间线或详情中展示未观察到危险行为或现象的说明，但 MUST NOT 使用告警样式
- **AND** Review 的严重级别、核查状态和列表数量 MUST 保持不变

#### Scenario: 需要复核时通知

- **WHEN** 相机启用快速研判通知，severity 为 alert 且 `needs_review` 为真
- **THEN** 系统 MUST 发送一次快速研判通知
- **AND** 通知标题 MUST 使用快速研判总体标题
- **AND** 通知 MUST 链接到对应 Review

#### Scenario: 历史结果通知回退

- **WHEN** 需要发送通知的快速研判结果缺少总体标题
- **THEN** 通知 MUST 使用摘要或首个已检测行为的本地化标题作为回退
- **AND** MUST NOT 因缺少标题而发送失败或发送空标题

#### Scenario: 不需要复核或未启用通知

- **WHEN** `needs_review` 为假、severity 不是 alert，或相机未启用快速研判通知
- **THEN** 系统 MUST NOT 发送快速研判通知

## REMOVED Requirements

### Requirement: 行为输出语义

**Reason**: 固定四类行为的输出语义被危险行为或现象输出语义取代，新要求使用总体标题、危险行为或现象列表和摘要，不再要求 `possible_fall`、`possible_fight`、`possible_climb`、`possible_fare_evasion` 四字段。

**Migration**: 无需配置迁移。历史四字段结果通过历史快速研判结果兼容展示继续可读；新结果使用危险行为或现象列表。

### Requirement: 逃票行为覆盖

**Reason**: 固定逃票分类被危险行为或现象识别取代。逃票仍作为非穷尽示例保留在内置提示词中，但不再作为独立强制分类或单独 schema 字段。

**Migration**: 无需配置迁移。历史结果中的 `possible_fare_evasion` 通过历史快速研判结果兼容展示继续可读；新结果使用危险行为或现象列表报告同一行为。

### Requirement: 历史三类结果兼容展示

**Reason**: 由新增的历史快速研判结果兼容展示取代，新要求同时覆盖三类、四字段旧结果和新的危险行为或现象列表。

**Migration**: 无需配置迁移。前端按新的兼容要求读取旧结果，已存储的快速研判数据保持不变。
