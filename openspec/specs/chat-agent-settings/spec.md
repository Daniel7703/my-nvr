# chat-agent-settings Specification

## Purpose

定义 myVision 设置页中的 OpenJiuwen 智能体管理界面，使管理员无需编辑 YAML 即可配置 harness 连接、模型、skill 和运行参数，并完成连接与模型验证。界面必须保护模型密钥、区分配置来源与环境变量回退，并把修改安全地应用到后续聊天 run。

## Requirements

### Requirement: 智能体设置入口与管理员权限

系统 SHALL 在设置页提供仅管理员可访问的“助手智能体”设置视图，并在导航中显示明确入口。视图 MUST 展示当前 harness 是否启用、是否可达、生成式 AI chat 角色当前使用的 provider 与模型、已安装 skill 数量以及最近一次可读错误。非管理员 MUST 看不到该入口，直接请求相关页面或接口 MUST 返回 403。功能关闭或 harness 未配置时，视图 MUST 仍可打开并说明如何启用。

#### Scenario: 管理员打开智能体设置

- **WHEN** 管理员进入设置页的助手智能体
- **THEN** 页面 MUST 显示连接和 skill 区域
- **AND** MUST 显示当前启用状态、可达状态和生成式 AI chat 模型摘要
- **AND** MUST NOT 显示 agent 类型、权限模式、模型配置或生成参数编辑器

#### Scenario: 非管理员访问

- **WHEN** 非管理员用户请求助手智能体页面、状态、skill 列表或探测接口
- **THEN** 系统 MUST 返回 403
- **AND** MUST NOT 返回 harness 地址、模型名、API Key 或 skill 详情

#### Scenario: harness 未启用

- **WHEN** 管理员打开助手智能体且 harness 未启用
- **THEN** 页面 MUST 说明当前聊天使用内置循环
- **AND** MUST 提供启用连接和前往生成式 AI 配置聊天模型的说明或入口
- **AND** MUST NOT 显示连接失败作为错误

#### Scenario: harness 不可达

- **WHEN** harness 已启用但当前不可达
- **THEN** 页面 MUST 显示不可达状态和可读原因
- **AND** 管理员 MUST 能保存配置或稍后重试连接测试

#### Scenario: 未配置聊天模型

- **WHEN** 生成式 AI 没有承担 chat 角色的 provider
- **THEN** 状态摘要 MUST 说明当前没有可用的聊天模型
- **AND** MUST 提供前往生成式 AI 设置的说明或入口
- **AND** 页面 MUST NOT 把缺少聊天模型报告为 harness 配置保存失败

### Requirement: harness 连接设置与连接测试

连接设置 SHALL 包括启用开关、harness 地址、MCP 地址和高级 MCP 主机/端口。设置 MUST NOT 包含 agent 类型或权限模式；这两项由对话页按请求选择，缺省时回退到 `chat.harness.agent` 与 `chat.harness.mode`。地址 MUST 通过 `http://` 或 `https://` 校验。保存 MUST 写入 `chat.harness`、对后续 run 生效且不要求重启 myVision；修改 MCP 监听地址 MUST 提示重启。保存精简表单 MUST 保留已有 `agent`、`mode`、`model` 和 `runtime`。连接测试 MUST 由管理员触发，使用当前表单地址返回可达性、模型、延迟或可读错误，且 MUST NOT 保存配置或创建 run。

#### Scenario: 保存连接设置

- **WHEN** 管理员填写有效 harness 地址并保存
- **THEN** 系统 MUST 写入 `chat.harness`
- **AND** 后续创建的 run MUST 使用新的地址
- **AND** run 的 agent 与权限模式 MUST 来自对话页请求或既有配置回退
- **AND** 页面 MUST 显示保存成功

#### Scenario: 设置页不提供 agent 与权限模式

- **WHEN** 管理员打开助手智能体的连接设置
- **THEN** 页面 MUST NOT 显示 agent 类型选择器
- **AND** MUST NOT 显示权限模式选择器
- **AND** 对话页选择的 agent 与权限模式 MUST 继续随请求生效

#### Scenario: 保存时保留旧字段

- **WHEN** 已保存配置包含 `chat.harness.agent`、`mode`、`model` 或 `runtime`，管理员用精简表单保存其他连接设置
- **THEN** 系统 MUST 保留这些已存在的值
- **AND** MUST NOT 因表单未展示它们而删除或清空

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

### Requirement: 配置保存、状态刷新与失败回滚

智能体设置 SHALL 使用现有配置写入接口保存，并在写入前执行完整配置校验、文件锁和原子替换。保存成功后系统 MUST 刷新状态摘要，并 MUST 让后续 run 使用新配置；保存失败时 MUST 保留旧配置和旧状态，MUST NOT 留下部分字段。harness 不可达 MUST NOT 阻止保存配置，但页面 MUST 明确显示当前不可达。

状态摘要 SHALL 显示配置是否启用、harness 是否可达、生成式 AI chat 角色当前使用的 provider 与模型、skill 数量和最近错误，并 MUST 支持手动刷新。状态摘要 MUST NOT 再显示模型来源是配置还是环境变量，MUST NOT 提供模型探测入口。连接测试和 skill 刷新 MUST 不修改已保存配置。页面关闭或刷新后 MUST 从 `/config` 重新读取已保存值，MUST NOT 把未保存的表单值当作已生效配置。

#### Scenario: 保存成功并刷新状态

- **WHEN** 管理员保存有效配置
- **THEN** 系统 MUST 原子写入配置
- **AND** MUST 刷新连接、chat 模型和 skill 状态摘要
- **AND** 后续 run MUST 使用新配置

#### Scenario: 状态使用 chat 角色模型

- **WHEN** 状态摘要加载成功且生成式 AI 配置了 chat 角色
- **THEN** 页面 MUST 显示该角色的 provider 与模型名
- **AND** MUST NOT 显示 config/env 模型来源
- **AND** MUST NOT 显示模型探测按钮

#### Scenario: 保存失败回滚

- **WHEN** 配置校验或文件写入失败
- **THEN** 系统 MUST 保留旧配置
- **AND** MUST 显示可读错误
- **AND** MUST NOT 留下部分字段或部分 skill 启用集合

#### Scenario: harness 不可达时保存

- **WHEN** harness 当前不可达但配置格式有效
- **THEN** 系统 MUST 允许保存
- **AND** 状态摘要 MUST 显示不可达
- **AND** 后续 run MUST 按现有回退规则处理

#### Scenario: 页面重新加载

- **WHEN** 管理员关闭并重新打开助手智能体
- **THEN** 页面 MUST 从已保存配置重新读取值
- **AND** MUST NOT 保留未保存的连接修改

#### Scenario: 状态刷新失败

- **WHEN** 状态、健康或 skill 刷新请求失败
- **THEN** 页面 MUST 显示可读错误
- **AND** MUST 保留已保存配置和当前表单值
- **AND** MUST NOT 把状态刷新失败报告为配置保存失败

### Requirement: 旧模型与运行参数配置的兼容

系统 SHALL 继续接受包含 `chat.harness.model` 与 `chat.harness.runtime` 的旧配置。运行时 MUST 忽略这两个字段，MUST NOT 把它们下发给 harness；设置页 MUST NOT 展示或修改它们。保存精简表单时 MUST 保留文件中已有的值。

#### Scenario: 旧配置仍可加载

- **WHEN** 配置文件包含完整的 `chat.harness.model` 或 `chat.harness.runtime`
- **THEN** myVision MUST 正常加载配置
- **AND** 后续 harness run MUST NOT 使用这些字段
- **AND** 系统 MUST NOT 因这些字段而拒绝启动

#### Scenario: 保存时保留弃用字段

- **WHEN** 管理员在包含弃用字段的配置上保存助手智能体设置
- **THEN** 系统 MUST 保留原有 `chat.harness.model` 与 `chat.harness.runtime`
- **AND** MUST NOT 用空值覆盖它们

#### Scenario: 设置页不展示弃用字段

- **WHEN** 管理员打开助手智能体设置
- **THEN** 页面 MUST NOT 显示模型 base URL、模型名、API Key 或生成参数输入
- **AND** 页面 MUST NOT 显示模型探测入口
