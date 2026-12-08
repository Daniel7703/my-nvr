# Spec Delta

## MODIFIED Requirements

### Requirement: 快速研判自定义提示词编辑

配置界面 SHALL 通过同一个合并编辑器编辑快速研判提示词，保存时写入 `review.genai.fast_triage.prompt`。用户 SHALL 能直接修改当前显示的内置或自定义内容并保存；恢复按钮 MUST 清除自定义覆盖并重新显示内置模板。编辑、恢复和清空 MUST 只修改表单，MUST NOT 自动保存；保存后 MUST 只影响后续研判尝试。界面 MUST 说明快速研判弹窗只展示标题、描述、评分和风险等级，自定义提示词仍需保留危险行为识别、正常活动排除、清晰标题和可见依据等约束。

#### Scenario: 以内置提示词为起点

- **WHEN** 用户打开尚未配置自定义提示词的快速行为研判设置
- **THEN** 合并编辑器 MUST 已经以内置模板作为可编辑起点
- **AND** 用户 MUST 能直接修改并保存
- **AND** MUST NOT 需要额外点击复制按钮

#### Scenario: 直接编辑内置内容并保存

- **WHEN** 用户在没有自定义提示词时修改合并编辑器中的内置内容并保存
- **THEN** 表单 MUST 把修改后的完整文本写入 `review.genai.fast_triage.prompt`
- **AND** 后续研判 MUST 使用该自定义文本
- **AND** 界面 MUST 说明当前使用自定义提示词

#### Scenario: 编辑并保存自定义提示词

- **WHEN** 用户修改已有的自定义提示词并保存配置
- **THEN** 表单 MUST 把完整文本写入 `review.genai.fast_triage.prompt`
- **AND** 其他快速研判字段和 Review GenAI 配置 MUST 保持不变

#### Scenario: 自定义提示词替换提示

- **WHEN** 用户填写自定义提示词
- **THEN** 界面 MUST 说明该内容会完整替换内置提示词
- **AND** MUST 说明快速研判弹窗只展示标题、描述、评分和风险等级，`behaviors` 不作为独立字段展示
- **AND** SHOULD 提醒用户自行保留“仅报告危险行为或现象”“正常活动不报告”、清晰标题、可见依据和需要人工复核等说明
- **AND** 系统 MUST NOT 在发送时静默追加内置规则

#### Scenario: 恢复系统原始内置提示词

- **WHEN** 用户点击“恢复系统原始内置提示词”
- **THEN** 合并编辑器 MUST 重新显示内置模板
- **AND** 表单中的自定义提示词 MUST 被清除
- **AND** 界面 MUST 说明当前使用内置提示词
- **AND** MUST NOT 自动保存配置

#### Scenario: 恢复后保存

- **WHEN** 用户点击恢复按钮并保存配置
- **THEN** `review.genai.fast_triage.prompt` MUST 保存为空值或未设置
- **AND** 后续研判 MUST 使用内置提示词

#### Scenario: 清空恢复内置提示词

- **WHEN** 用户清空编辑器内容并保存
- **THEN** 配置 MUST 保存为空值或未设置
- **AND** 后续研判 MUST 使用内置提示词
- **AND** 界面 MUST 重新说明当前使用内置提示词

#### Scenario: 保存后不重跑当前 Review

- **WHEN** 用户保存新的自定义提示词
- **THEN** 界面 MUST NOT 自动重新研判已有 Review
- **AND** 新提示词 MUST 从后续尝试开始生效

#### Scenario: 文案国际化

- **WHEN** 用户切换界面语言
- **THEN** 提示词展示、编辑、恢复、翻译、变量说明和错误提示 MUST 使用对应语言
- **AND** MUST NOT 回退为硬编码英文或原始配置键名
