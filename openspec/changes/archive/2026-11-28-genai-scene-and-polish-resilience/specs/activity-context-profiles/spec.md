## ADDED Requirements

### Requirement: 活动场景目录的加载与失败状态

配置界面 SHALL 区分活动场景目录的加载中、加载失败和场景确实不存在三种状态。目录尚未完成或请求失败时，界面不得把内置场景判为不存在，并 SHALL 在目录可用后为当前已选场景补填提示词。

#### Scenario: 目录加载中不误报场景不存在

- **WHEN** 用户在 `/genai/activity_contexts` 返回前选择了一个内置场景
- **THEN** 界面显示目录正在加载，不显示“模板不存在”警告
- **AND** 请求成功后，当前选择对应的提示词自动填充

#### Scenario: 目录加载失败后重试

- **WHEN** `/genai/activity_contexts` 请求失败
- **THEN** 界面显示目录不可用与重试入口，不把场景判为不存在
- **AND** 重试成功后，当前已选场景的提示词自动填充

#### Scenario: 场景确实不存在

- **WHEN** 目录已经成功加载，用户选择的场景不在内置或自定义场景中
- **THEN** 界面继续显示现有的“模板不存在”警告，并且不填充提示词

### Requirement: 空白自定义提示词按未设置处理

配置校验 SHALL 按去除首尾空白后的内容判断 `activity_context_prompt` 是否为空。仅包含空白的值 SHALL 被视为未设置，并继续按所选活动场景解析提示词。

#### Scenario: 纯空白提示词不覆盖场景

- **WHEN** `review.genai.activity_context_prompt` 只包含空格、制表符或换行
- **THEN** 配置校验将其视为未设置
- **AND** 使用所选活动场景的提示词，不把空白字符串发送给模型
