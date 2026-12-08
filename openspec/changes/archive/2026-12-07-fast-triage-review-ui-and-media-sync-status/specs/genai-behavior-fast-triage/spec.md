# Spec Delta

## ADDED Requirements

### Requirement: 核查卡片展示快速研判标题

Review 卡片对应成功的快速研判结果且存在可用标题时，缩略图下方 MUST 显示该快速研判标题，MUST NOT 继续显示固定的“需要复核”文案。没有可用标题时 MUST 回退为“需要复核”，再回退为现有状态文案。正常无行为或非成功结果 MUST NOT 使用告警样式。点击标题 MUST 打开快速研判弹窗，展示 MUST NOT 改变 Review 的严重级别、核查状态或列表数量。完整 GenAI 摘要标题存在时 MUST 保持其现有展示，且 MUST NOT 阻止快速研判标题显示。

#### Scenario: 缩略图下方显示分析标题

- **WHEN** Review 卡片对应成功快速研判且结果包含标题
- **THEN** 缩略图下方 MUST 显示该标题
- **AND** MUST NOT 显示固定的“需要复核”文案
- **AND** 标题 MUST 使用与快速研判结果一致的本地化文本

#### Scenario: 缺少标题时回退

- **WHEN** 成功快速研判结果没有可用标题
- **THEN** 缩略图下方 MUST 显示“需要复核”
- **AND** MUST NOT 显示空白或伪造标题

#### Scenario: 正常行为不显示告警标题

- **WHEN** 快速研判成功且没有危险行为或现象
- **THEN** 缩略图下方 MUST 使用现有“未观察到危险行为”文案
- **AND** MUST NOT 显示快速研判标题或告警样式

#### Scenario: 点击打开弹窗

- **WHEN** 用户点击缩略图下方的快速研判标题
- **THEN** 桌面端 MUST 打开快速研判对话框
- **AND** 移动端 MUST 打开快速研判抽屉
- **AND** 弹窗内容 MUST 与通过快速研判徽标打开时一致

#### Scenario: 与完整摘要标题共存

- **WHEN** 同一 Review 同时存在完整 GenAI 摘要标题和快速研判标题
- **THEN** 两个标题 MUST 按各自现有位置展示
- **AND** MUST NOT 因完整摘要标题存在而隐藏快速研判标题

## MODIFIED Requirements

### Requirement: 危险行为或现象输出语义

快速研判结果 SHALL 包含清晰总体标题 `title`、危险行为或现象列表 `behaviors`、简短 `summary`、0 到 1 的总体分值 `score` 和 0 到 2 的风险等级 `risk_level`。`risk_level` MUST 使用 0 正常、1 需要复核、2 安全关注。`behaviors` MUST NOT 被限制为预定义分类，但 MUST 只包含可能造成人身伤害、财产损失、运营安全风险，或明显违反通行/票务规则的行为或现象；正常行走、站立、交谈、排队、正常车辆通行等活动 MUST NOT 被报告。每个条目 MUST 包含清晰标题、0 到 1 的置信度和简短可见依据。标题 MUST 直接描述可见动作、现象及相关人员、车辆、物体或位置，MUST NOT 使用 `possible`、`suspected`、`abnormal`、`anomaly`、`unusual`、`疑似`、`异常`、`可疑` 等模糊措辞。`needs_review` MUST 由 `behaviors` 是否非空推导。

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

#### Scenario: 危险结果包含分值与风险等级

- **WHEN** 快速研判成功且至少有一个危险行为或现象
- **THEN** `score` MUST 在 0 到 1 之间并反映总体判断的可信度
- **AND** `risk_level` MUST 为 1 或 2
- **AND** `risk_level` MUST 与行为严重程度一致，MUST NOT 把需要复核的结果标为正常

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

快速行为研判结果弹窗 SHALL 采用与 GenAI 摘要弹窗相同的容器选择、内容间距、标题层级和标签/值排版；桌面端使用对话框，移动端使用抽屉。成功结果 MUST 只展示标题、描述、分值和风险等级四个字段，分别对应快速研判标题、摘要、`score` 百分比和 `risk_level` 本地化文案。描述或分值缺失时 MUST 使用兼容回退。非成功结果 MUST 展示状态和可读说明，存在已知原因时 MUST 展示原因。弹窗 MAY 在字段之外保留范围提示和帧信息，但 MUST NOT 改变 Review 的严重级别、未核查计数或列表数量。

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
- **AND** 风险等级 MUST 使用当前界面语言的正常、需要复核或安全关注文案
- **AND** MUST NOT 把状态、行为列表或证据渲染为额外字段

#### Scenario: 分值格式

- **WHEN** 成功结果显示分值
- **THEN** 分值 MUST 以 `score * 100` 四舍五入后的整数百分比展示
- **AND** `score` 为 0 时 MUST 显示 `0%`

#### Scenario: 没有危险行为或现象

- **WHEN** 快速研判成功且危险行为或现象列表为空
- **THEN** 弹窗 MUST 展示表示未观察到危险行为或现象的标题和描述
- **AND** 分值 MUST 显示 `0%`
- **AND** 风险等级 MUST 显示正常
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

### Requirement: 快速研判标题展示

当核查页面播放器或警报视频对应的 Review 存在成功的快速研判结果、结果 `needs_review` 为真且包含可展示标题时，系统 SHALL 在视频顶部以与完整 GenAI 摘要标题一致的定位、尺寸、圆角和配色展示该标题。存在完整摘要标题时 MUST 只展示完整摘要标题，MUST NOT 同时展示两个顶部标题。标题 MUST 可点击并打开快速研判弹窗。失败、超时、不可用、跳过、没有可用标题或 `needs_review` 为假的结果 MUST NOT 展示顶部标题。展示标题 MUST NOT 改变 Review 的严重级别、核查状态、列表数量或播放位置。

#### Scenario: 核查页面播放器展示标题

- **WHEN** 用户在核查页面打开存在成功快速研判结果且包含总体标题的视频
- **THEN** 视频窗口顶部中间 MUST 展示该标题
- **AND** 定位、尺寸、圆角和配色 MUST 与普通核查视频的完整 GenAI 摘要标题一致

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

前端 SHALL 同时兼容包含 `behaviors`、`score` 和 `risk_level` 的新结果与已存储的四字段结果（`possible_fall`、`possible_fight`、`possible_climb`、`possible_fare_evasion`）。读取旧结果时 MUST 把每个 `detected` 为真的字段转换为行为条目；缺失 `score` MUST 回退为已检测行为的最高置信度，缺失 `risk_level` MUST 回退为有已检测行为时 1、否则 0。缺失字段 MUST 按未检测处理，MUST NOT 报错或推断行为发生。旧结果缺少总体 `title` 时 MUST 使用 `summary`、`reason` 或首个已检测行为标题作为回退；没有可用标题时 MUST NOT 展示顶部标题或卡片标题。

#### Scenario: 展示旧四字段结果

- **WHEN** Review 中的快速研判结果只包含 `possible_fall`、`possible_fight`、`possible_climb`、`possible_fare_evasion` 四字段
- **THEN** 弹窗 MUST 正常展示标题、描述、分值和风险等级
- **AND** 分值 MUST 使用已检测行为的最高置信度
- **AND** 风险等级 MUST 为需要复核
- **AND** 缺失字段 MUST 按未检测处理
- **AND** 页面 MUST NOT 抛出错误

#### Scenario: 旧结果全部未检测

- **WHEN** 旧四字段结果中所有 `detected` 都为假
- **THEN** 弹窗 MUST 展示未观察到危险行为或现象的说明
- **AND** `score` MUST 按 0 处理
- **AND** `risk_level` MUST 按 0 处理
- **AND** `needs_review` MUST 按假处理
- **AND** MUST NOT 产生快速研判通知、警报或视频顶部标题

#### Scenario: 新结果使用危险行为或现象列表

- **WHEN** 快速研判成功并保存新结果
- **THEN** 结果 MUST 包含总体标题、危险行为或现象列表、摘要、分值和风险等级
- **AND** 前端 MUST 使用这些字段展示标题、描述、分值和风险等级
- **AND** MUST NOT 假定行为名称来自固定四字段

#### Scenario: 新结果缺少可选兼容字段

- **WHEN** 新结果包含 `behaviors` 但缺少 `score` 或 `risk_level`
- **THEN** 前端 MUST 使用已检测行为的最高置信度作为分值
- **AND** MUST 使用有行为时 1、否则 0 作为风险等级
- **AND** MUST NOT 因字段缺失而报错

#### Scenario: 旧结果标题回退

- **WHEN** 旧四字段结果缺少总体标题
- **THEN** 前端 MUST 使用摘要、原因或首个已检测行为标题作为回退标题
- **AND** 没有可用标题时 MUST NOT 展示视频顶部标题或缩略图标题
