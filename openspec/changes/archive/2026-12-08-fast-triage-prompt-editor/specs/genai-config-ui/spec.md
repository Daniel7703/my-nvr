# Spec Delta

## MODIFIED Requirements

### Requirement: 快速研判内置提示词展示

配置界面 SHALL 在快速行为研判设置中用一个合并编辑器展示当前生效的提示词：存在自定义提示词时显示自定义内容，否则显示后端内置模板。界面 MUST 明确当前使用内置还是自定义提示词，并展示受支持变量及含义。内置模板 MUST 从只读接口获取，MUST NOT 在前端复制维护。内置模板 SHALL 体现危险行为或现象识别、正常活动不报告和非穷尽示例，并说明标题必须清晰直接、不得使用模糊前缀。

#### Scenario: 默认展示内置提示词

- **WHEN** 用户打开尚未配置自定义提示词的快速行为研判设置
- **THEN** 合并编辑器 MUST 直接显示从后端获取的内置提示词模板
- **AND** 界面 MUST 说明当前使用内置提示词
- **AND** MUST NOT 再要求用户先把内置模板复制到另一个编辑框

#### Scenario: 展示已保存的自定义提示词

- **WHEN** 用户打开已配置自定义提示词的快速行为研判设置
- **THEN** 合并编辑器 MUST 显示已保存的自定义内容
- **AND** 界面 MUST 说明当前使用自定义提示词

#### Scenario: 展示可用变量

- **WHEN** 用户查看快速研判提示词编辑器
- **THEN** 界面 MUST 列出摄像头、Review 开始时间、区域、人数、帧时间和首选语言等可用变量
- **AND** MUST 说明未知变量会保持原样

#### Scenario: 模板内容体现危险行为或现象识别

- **WHEN** 用户查看内置提示词内容
- **THEN** 模板 MUST 说明只报告危险行为或现象，不限于固定分类
- **AND** 模板中的示例 MUST 明确为非穷尽参考，例如翻越围栏、逃票、打架、摔倒、人群聚集骚乱、着火、爆炸
- **AND** 模板 MUST 说明正常行走、站立、交谈、排队、正常车辆通行等正常活动不得报告
- **AND** 模板 MUST 要求直接、具体的标题并禁止模糊标题前缀

#### Scenario: 模板加载中

- **WHEN** 内置提示词请求尚未完成
- **THEN** 界面 MUST 显示加载状态
- **AND** 已保存的自定义提示词 MUST 仍可显示和编辑
- **AND** MUST NOT 把空模板误显示为内置提示词为空

#### Scenario: 模板加载失败

- **WHEN** 内置提示词请求失败
- **THEN** 界面 MUST 显示可读错误和重试操作
- **AND** 用户仍 MUST 能编辑和保存自定义提示词及其他快速研判配置
- **AND** MUST NOT 因加载失败而阻止保存

### Requirement: 快速研判自定义提示词编辑

配置界面 SHALL 通过同一个合并编辑器编辑快速研判提示词，保存时写入 `review.genai.fast_triage.prompt`。用户 SHALL 能直接修改当前显示的内置或自定义内容并保存；恢复按钮 MUST 清除自定义覆盖并重新显示内置模板。编辑、恢复和清空 MUST 只修改表单，MUST NOT 自动保存；保存后 MUST 只影响后续研判尝试。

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
- **AND** 界面 SHOULD 提醒用户自行保留“仅报告危险行为或现象”“正常活动不报告”、清晰标题、可见依据和需要人工复核等说明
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

## ADDED Requirements

### Requirement: 快速研判提示词本地化翻译

配置界面 SHALL 在快速研判提示词编辑器中提供“转换成本地语言”操作。点击后 MUST 使用已配置的 chat 角色模型，把当前编辑器内容翻译为当前界面语言，并保留变量、结构、阈值和规则。结果 MUST 先显示为预览，用户确认后才写入编辑器，且 MUST NOT 自动保存。请求中 MUST 禁用按钮并防止重复提交；空内容、未配置 chat 角色、结果缺少变量、超过 20000 字符、超时或失败 MUST 给出可读提示并保持原内容。

#### Scenario: 翻译成功并应用

- **WHEN** 用户点击“转换成本地语言”且编辑器包含提示词
- **THEN** 系统 MUST 使用 chat 角色模型翻译当前编辑器内容
- **AND** 界面 MUST 先显示翻译结果预览
- **AND** 用户确认后编辑器 MUST 使用翻译结果，并标记表单已修改
- **AND** MUST NOT 自动保存配置

#### Scenario: 跟随界面语言

- **WHEN** 用户把界面语言从简体中文切换为英文后点击翻译
- **THEN** 翻译目标 MUST 从中文变为英文
- **AND** MUST NOT 依赖 Review 的首选语言配置

#### Scenario: 保留变量

- **WHEN** 翻译结果包含摄像头、Review 开始时间、区域、人数、帧时间或首选语言变量
- **THEN** 每个变量 MUST 保持原有名称和 `$` 前缀
- **AND** MUST NOT 翻译变量名或把变量替换成具体值

#### Scenario: 翻译结果缺少变量

- **WHEN** 翻译结果缺少源文本中的任一变量
- **THEN** 系统 MUST NOT 把结果写入编辑器
- **AND** 界面 MUST 显示可读错误
- **AND** 编辑器内容 MUST 保持不变

#### Scenario: 内容为空

- **WHEN** 用户点击翻译但编辑器没有内容
- **THEN** 系统 MUST NOT 发送请求
- **AND** 界面 MUST 提示先填写提示词

#### Scenario: 未配置 chat 角色

- **WHEN** 没有为 chat 角色分配模型
- **THEN** 系统 MUST NOT 发送请求
- **AND** 界面 MUST 显示可读提示
- **AND** 用户仍 MUST 能手动编辑和保存提示词

#### Scenario: 请求失败或超时

- **WHEN** 翻译请求失败或超时
- **THEN** 界面 MUST 显示可读错误
- **AND** 编辑器内容 MUST 保持不变
- **AND** 用户 MUST 能重试或继续手动编辑

#### Scenario: 翻译结果超过长度上限

- **WHEN** 翻译结果超过 20000 个字符
- **THEN** 系统 MUST NOT 把结果写入编辑器
- **AND** 界面 MUST 显示长度错误
- **AND** 用户 MUST 能继续编辑原内容

#### Scenario: 请求进行中防止重复提交

- **WHEN** 翻译请求正在进行
- **THEN** 翻译按钮 MUST 显示处理中状态并禁用
- **AND** 系统 MUST NOT 发送重复请求

#### Scenario: 翻译后继续编辑并保存

- **WHEN** 用户应用翻译结果后继续修改并保存配置
- **THEN** 表单 MUST 把修改后的完整文本写入 `review.genai.fast_triage.prompt`
- **AND** 翻译操作本身 MUST NOT 已经保存过配置

### Requirement: 快速研判提示词操作按钮仅显示图标

快速研判提示词编辑器中的操作按钮 SHALL 只显示图标，MUST NOT 显示可见文字标题。适用操作包括翻译、恢复系统内置提示词、模板加载失败重试，以及翻译预览的应用和取消。每个图标按钮 MUST 提供可访问名称和悬停提示，说明对应操作；按钮的启用、禁用、处理中和错误行为 MUST 与文字按钮版本一致。图标 MUST 使用项目现有图标库并保持足够点击区域。

#### Scenario: 翻译和恢复仅显示图标

- **WHEN** 用户查看快速研判提示词编辑器操作区
- **THEN** 翻译和恢复按钮 MUST 只显示图标
- **AND** MUST NOT 包含可见文字节点
- **AND** 每个按钮 MUST 提供可访问名称和悬停提示

#### Scenario: 重试仅显示图标

- **WHEN** 内置模板加载失败
- **THEN** 重试按钮 MUST 只显示图标
- **AND** MUST 提供可访问名称和悬停提示
- **AND** 点击后 MUST 重新加载内置模板

#### Scenario: 预览操作仅显示图标

- **WHEN** 翻译结果预览显示
- **THEN** 应用和取消按钮 MUST 只显示图标
- **AND** MUST 分别提供可访问名称和悬停提示
- **AND** 点击行为 MUST 与应用或取消文字按钮版本一致

#### Scenario: 处理中和禁用状态

- **WHEN** 翻译请求进行中或按钮不可用
- **THEN** 图标按钮 MUST 显示处理中或禁用状态
- **AND** MUST NOT 显示文字加载文案
- **AND** MUST 保留可访问名称

#### Scenario: 键盘和屏幕阅读器可访问

- **WHEN** 用户使用键盘或屏幕阅读器操作编辑器
- **THEN** 每个图标按钮 MUST 可获得焦点
- **AND** MUST 播报可访问名称
- **AND** 聚焦或悬停时 MUST 显示对应操作提示

#### Scenario: 图标按钮功能不变

- **WHEN** 用户通过图标按钮执行翻译、恢复、重试、应用或取消
- **THEN** 行为 MUST 与文字按钮版本一致
- **AND** MUST NOT 自动保存配置
