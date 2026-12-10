# Spec Delta

## Purpose

定义 myVision 设置页中的 OpenJiuwen 智能体管理界面，使管理员无需编辑 YAML 即可配置 harness 连接、模型、skill 和运行参数，并完成连接与模型验证。界面必须保护模型密钥、区分配置来源与环境变量回退，并把修改安全地应用到后续聊天 run。

## ADDED Requirements

### Requirement: 智能体设置入口与管理员权限

系统 SHALL 在设置页提供仅管理员可访问的智能体设置视图，并在导航中显示明确入口。视图 MUST 展示当前 harness 是否启用、是否可达、模型来源是配置还是环境变量、已安装 skill 数量以及最近一次可读错误。非管理员 MUST 看不到该入口，直接请求相关页面或接口 MUST 返回 403。功能关闭或 harness 未配置时，视图 MUST 仍可打开并说明如何启用。

#### Scenario: 管理员打开智能体设置

- **WHEN** 管理员进入设置页的智能体设置
- **THEN** 页面 MUST 显示连接、模型、skill 和运行参数区域
- **AND** MUST 显示当前启用状态、可达状态和模型来源摘要

#### Scenario: 非管理员访问

- **WHEN** 非管理员用户请求智能体设置页面、状态、skill 列表或探测接口
- **THEN** 系统 MUST 返回 403
- **AND** MUST NOT 返回 harness 地址、模型名、API Key 或 skill 详情

#### Scenario: harness 未启用

- **WHEN** 管理员打开智能体设置且 harness 未启用
- **THEN** 页面 MUST 说明当前聊天使用内置循环
- **AND** MUST 提供启用连接和配置模型的入口
- **AND** MUST NOT 显示连接失败作为错误

#### Scenario: harness 不可达

- **WHEN** harness 已启用但当前不可达
- **THEN** 页面 MUST 显示不可达状态和可读原因
- **AND** 管理员 MUST 能保存配置或稍后重试连接测试

### Requirement: harness 连接设置与连接测试

连接设置 SHALL 包括启用开关、harness 地址、agent 类型、权限模式、MCP 地址，以及需要高级配置时显示的 MCP 监听主机和端口。地址 MUST 通过 `http://` 或 `https://` 校验，MCP 地址 MUST 与 harness 地址使用相同的协议校验。保存连接设置 MUST 写入 `chat.harness`，并 MUST 对后续创建的 run 生效，MUST NOT 要求重启 myVision；修改 MCP 监听主机或端口 MUST 明确提示需要重启对应服务。

连接测试 SHALL 由管理员主动触发，MUST 使用当前表单中的地址和设置请求 harness 健康状态，返回是否可达、当前模型、延迟或可读错误。测试 MUST NOT 修改已保存配置，MUST NOT 创建聊天 run，MUST NOT 把模型密钥或完整内部错误返回给非管理员。测试失败时页面 MUST 保留已填写的连接设置。

#### Scenario: 保存连接设置

- **WHEN** 管理员填写有效 harness 地址并保存
- **THEN** 系统 MUST 写入 `chat.harness`
- **AND** 后续创建的 run MUST 使用新的地址、agent 和权限模式
- **AND** 页面 MUST 显示保存成功

#### Scenario: 无效连接地址

- **WHEN** 管理员提交空地址、不支持协议或格式无效的地址
- **THEN** 系统 MUST 拒绝保存
- **AND** MUST 保留已保存配置
- **AND** MUST 在对应字段显示错误

#### Scenario: 连接测试成功

- **WHEN** 管理员使用可达的 harness 地址触发连接测试
- **THEN** 页面 MUST 显示 harness 可达
- **AND** MUST 显示 harness 报告的模型和响应状态
- **AND** MUST NOT 修改已保存配置

#### Scenario: 连接测试失败

- **WHEN** 连接测试超时、连接被拒绝或 harness 返回不可解析响应
- **THEN** 页面 MUST 显示可读错误
- **AND** MUST 保留表单中的地址和设置
- **AND** MUST NOT 把测试失败报告为保存失败

#### Scenario: 修改 MCP 监听地址

- **WHEN** 管理员修改 MCP 监听主机或端口并保存
- **THEN** 系统 MUST 保存配置
- **AND** MUST 明确提示需要重启对应服务才能生效
- **AND** MUST NOT 声称 MCP 端点已经按新地址监听

### Requirement: 模型设置与环境变量回退

模型设置 SHALL 支持在 myVision 中配置 OpenAI 兼容模型，包括 base URL、模型名和 API Key。界面 MUST 提供“使用 sidecar 环境变量”和“在 myVision 中配置”两种明确模式；选择环境变量模式时 MUST NOT 写入模型字段，选择配置模式时 MUST 要求 base URL、模型名和 API Key 完整填写。已有配置 MUST 保持兼容，缺少模型配置时 MUST 继续使用 sidecar 环境变量。模型温度、输出 token、超时和重试次数属于运行参数，由独立区域管理。

模型设置保存后 MUST 随后续 run 下发给 sidecar，MUST NOT 要求重建 sidecar 容器。系统 SHALL 提供管理员可触发的模型探测，使用当前表单中的模型参数验证凭据和模型可用性；探测 MUST NOT 创建聊天 run 或持久化临时密钥，MUST NOT 在日志、响应或界面错误中回显 API Key。探测失败时 MUST 返回可读原因并保留表单内容。

#### Scenario: 使用环境变量

- **WHEN** 管理员选择使用 sidecar 环境变量
- **THEN** 系统 MUST NOT 写入模型配置字段
- **AND** 后续 run MUST 使用 sidecar 环境变量中的模型
- **AND** 页面 MUST 说明模型由 sidecar 管理

#### Scenario: 在 myVision 中配置模型

- **WHEN** 管理员选择在 myVision 中配置并填写完整的 base URL、模型名和 API Key
- **THEN** 系统 MUST 保存模型设置
- **AND** 后续 run MUST 携带这些模型设置
- **AND** 页面 MUST 显示模型来源为 myVision 配置

#### Scenario: 模型字段不完整

- **WHEN** 管理员选择配置模式但缺少 base URL、模型名或 API Key
- **THEN** 系统 MUST 拒绝保存
- **AND** MUST 指出缺失字段
- **AND** MUST 保留已保存的旧模型配置

#### Scenario: 模型探测成功

- **WHEN** 管理员使用有效的模型参数触发探测
- **THEN** 系统 MUST 验证 sidecar 能构建并使用该模型
- **AND** MUST 返回成功状态
- **AND** MUST NOT 创建聊天 run 或写入配置

#### Scenario: 模型探测失败

- **WHEN** 模型地址不可达、API Key 无效或模型名不受支持
- **THEN** 系统 MUST 返回可读失败原因
- **AND** MUST 保留表单内容
- **AND** MUST NOT 在错误消息中回显 API Key

#### Scenario: 从配置模式切回环境变量

- **WHEN** 管理员从 myVision 配置模式切回 sidecar 环境变量并保存
- **THEN** 系统 MUST 清除已保存的模型覆盖配置
- **AND** 后续 run MUST 重新使用 sidecar 环境变量
- **AND** 页面 MUST 更新模型来源摘要

### Requirement: skill 管理与启用集合

skill 管理 SHALL 列出已安装 skill 的名称、描述、来源（内置或用户）和加载问题，并允许管理员启用全部或选择部分 skill。列表 MUST 来自现有 skill 发现根，MUST NOT 读取或返回 `SKILL.md` 正文、脚本内容、配置根中的密钥或数据库。管理员 MUST 能刷新列表；新增、删除或修改 front matter 后，刷新 MUST 反映最新结果，不要求重启 myVision。

启用集合 SHALL 写入 `chat.skills.enabled`。空集合 MUST 表示启用全部已安装 skill；选择部分 skill 时 MUST 写入所选名称。后续 run MUST 使用新的启用集合。加载失败的 skill MUST 显示原因且 MUST NOT 被当作可启用项；已启用但后来失效的 skill MUST 在列表中标记为问题，run MUST 跳过它并继续使用其他有效 skill。

#### Scenario: 列出已安装 skill

- **WHEN** 管理员打开 skill 管理区域
- **THEN** 页面 MUST 列出所有有效 skill 的名称、描述和来源
- **AND** MUST 显示加载失败的 skill 及原因
- **AND** MUST NOT 显示 skill 文件正文或配置根内容

#### Scenario: 启用全部 skill

- **WHEN** 管理员选择启用全部 skill 并保存
- **THEN** 系统 MUST 把启用集合保存为空集合
- **AND** 后续 run MUST 使用全部已安装且有效的 skill

#### Scenario: 启用部分 skill

- **WHEN** 管理员勾选部分 skill 并保存
- **THEN** 系统 MUST 只把这些 skill 名称写入启用集合
- **AND** 后续 run MUST 只使用被启用的 skill

#### Scenario: skill 加载失败

- **WHEN** 某个 skill 缺少必需 front matter 或无法读取
- **THEN** 页面 MUST 显示该 skill 的问题
- **AND** MUST NOT 允许把它加入启用集合
- **AND** 其他有效 skill MUST 仍可管理

#### Scenario: 刷新 skill 列表

- **WHEN** 管理员在 skill 目录新增、删除或修改 skill 后点击刷新
- **THEN** 页面 MUST 显示最新发现结果
- **AND** 已删除的 skill MUST 从列表和启用集合中移除或标记
- **AND** MUST NOT 要求重启 myVision

#### Scenario: 非管理员读取 skill

- **WHEN** 非管理员请求 skill 列表
- **THEN** 系统 MUST 返回 403
- **AND** MUST NOT 返回 skill 名称、描述或问题详情

### Requirement: 运行参数与范围校验

运行参数 SHALL 包括 temperature、max tokens、超时和重试次数，并与模型设置一起随 run 下发。界面 MUST 显示每个参数的单位、默认值和有效范围；系统 MUST 在保存前校验范围，MUST 拒绝负数、零值（在不允许时）、超出上限或非数字输入。未配置运行参数时 MUST 使用 sidecar 现有默认值，MUST NOT 因缺少参数导致 run 失败。

运行参数修改 MUST 对后续创建的 run 生效，MUST NOT 影响已经开始的 run，MUST NOT 要求重启 sidecar。界面 MUST 在保存成功后显示新参数已应用，失败时 MUST 保留已保存值并显示字段错误。

#### Scenario: 保存有效运行参数

- **WHEN** 管理员填写范围内的 temperature、max tokens、超时和重试次数并保存
- **THEN** 系统 MUST 保存这些参数
- **AND** 后续 run MUST 使用新参数
- **AND** 已经开始的 run MUST 继续使用其创建时的参数

#### Scenario: 参数超出范围

- **WHEN** 管理员提交超出范围或非数字的参数
- **THEN** 系统 MUST 拒绝保存
- **AND** MUST 显示具体字段和有效范围
- **AND** MUST 保留已保存配置

#### Scenario: 未配置运行参数

- **WHEN** 配置中没有运行参数
- **THEN** 系统 MUST 使用 sidecar 默认值
- **AND** 后续 run MUST 正常创建

#### Scenario: sidecar 重启后的参数

- **WHEN** sidecar 因部署原因重启
- **THEN** Frigate MUST 在后续 run 中继续下发已保存的运行参数
- **AND** MUST NOT 依赖 sidecar 进程内状态保留这些参数

### Requirement: 密钥保护与配置脱敏

模型 API Key MUST 使用密码输入并默认打码。系统 MUST 在 `/config` 响应中把 `chat.harness.model.api_key` 替换为现有脱敏占位符，MUST NOT 向非管理员或普通配置读取返回原始密钥。界面 MUST 能识别“已保存密钥”状态；管理员未修改密钥时 MUST 保留原值，MUST NOT 用空值或占位符覆盖。替换或清除密钥 MUST 是显式操作。

系统 MUST NOT 在日志、错误消息、探测响应、run 请求日志或 sidecar 检查点中记录 API Key。连接测试和模型探测的错误 MAY 包含上游错误摘要，但 MUST 先移除密钥、令牌和认证头。配置写入失败时 MUST 回滚，MUST NOT 把包含密钥的请求体写入日志。

#### Scenario: 配置响应脱敏

- **WHEN** 任意已认证用户读取 `/config`
- **THEN** `chat.harness.model.api_key` MUST 返回脱敏占位符
- **AND** MUST NOT 返回原始 API Key

#### Scenario: 保存未修改密钥

- **WHEN** 管理员修改模型名但保持已保存密钥不变
- **THEN** 系统 MUST 保留原 API Key
- **AND** MUST NOT 把脱敏占位符写入配置
- **AND** MUST NOT 因占位符被当作新密钥而拒绝保存

#### Scenario: 替换密钥

- **WHEN** 管理员输入新的 API Key 并保存
- **THEN** 系统 MUST 使用新密钥
- **AND** 保存后 MUST 重新以脱敏形式显示
- **AND** MUST NOT 在响应或日志中回显新密钥

#### Scenario: 清除密钥

- **WHEN** 管理员显式清除 API Key 并确认
- **THEN** 系统 MUST 删除已保存密钥
- **AND** 后续 run MUST 回退到 sidecar 环境变量，或在没有回退时返回可读错误

#### Scenario: 日志与检查点不含密钥

- **WHEN** 系统记录配置保存、连接测试、模型探测或 run 创建
- **THEN** 日志和检查点 MUST NOT 包含 API Key
- **AND** 错误消息 MUST 移除认证头和密钥片段

### Requirement: 配置保存、状态刷新与失败回滚

智能体设置 SHALL 使用现有配置写入接口保存，并在写入前执行完整配置校验、文件锁和原子替换。保存成功后系统 MUST 刷新状态摘要，并 MUST 让后续 run 使用新配置；保存失败时 MUST 保留旧配置、旧密钥和旧状态，MUST NOT 留下部分字段。harness 不可达 MUST NOT 阻止保存配置，但页面 MUST 明确显示当前不可达。

状态摘要 SHALL 显示配置是否启用、harness 是否可达、模型来源、skill 数量和最近错误，并 MUST 支持手动刷新。连接测试、模型探测和 skill 刷新 MUST 不修改已保存配置。页面关闭或刷新后 MUST 从 `/config` 重新读取已保存值，MUST NOT 把未保存的表单值当作已生效配置。

#### Scenario: 保存成功并刷新状态

- **WHEN** 管理员保存有效配置
- **THEN** 系统 MUST 原子写入配置
- **AND** MUST 刷新连接、模型和 skill 状态摘要
- **AND** 后续 run MUST 使用新配置

#### Scenario: 保存失败回滚

- **WHEN** 配置校验或文件写入失败
- **THEN** 系统 MUST 保留旧配置和旧密钥
- **AND** MUST 显示可读错误
- **AND** MUST NOT 留下部分字段或部分 skill 启用集合

#### Scenario: harness 不可达时保存

- **WHEN** harness 当前不可达但配置格式有效
- **THEN** 系统 MUST 允许保存
- **AND** 状态摘要 MUST 显示不可达
- **AND** 后续 run MUST 按现有回退规则处理

#### Scenario: 页面重新加载

- **WHEN** 管理员关闭并重新打开智能体设置
- **THEN** 页面 MUST 从已保存配置重新读取值
- **AND** MUST NOT 保留未保存的密钥或连接修改

#### Scenario: 状态刷新失败

- **WHEN** 状态、健康或 skill 刷新请求失败
- **THEN** 页面 MUST 显示可读错误
- **AND** MUST 保留已保存配置和当前表单值
- **AND** MUST NOT 把状态刷新失败报告为配置保存失败
