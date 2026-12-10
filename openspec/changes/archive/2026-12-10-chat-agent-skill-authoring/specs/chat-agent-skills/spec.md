# Spec Delta

## ADDED Requirements

### Requirement: 智能体创作 skill 的写工具

系统 SHALL 在工具注册表提供 `create_skill`、`update_skill`、`delete_skill` 三个工具，`access` MUST 为 `write`。`create_skill` 接受名称、描述与正文；`update_skill` 接受名称与可选的描述、正文；`delete_skill` 接受名称。三个工具 MUST 返回结构化结果，包含名称、动作与是否已启用。

#### Scenario: 创建工具可用

- **WHEN** 完全权限的管理员在对话中要求创建 skill
- **THEN** 工具列表包含 `create_skill`，调用后返回新 skill 的名称与启用状态

#### Scenario: 只读模式不暴露

- **WHEN** run 使用只读权限
- **THEN** 三个写工具都不出现在工具列表中，直接调用也被拒绝

#### Scenario: 更新与删除

- **WHEN** 管理员依次调用 `update_skill` 与 `delete_skill`
- **THEN** 正文被替换后删除成功，两次调用都返回对应动作的结果

### Requirement: 写入位置与内置根只读

skill 写入 MUST 只发生在用户根 `<CONFIG_DIR>/chat_skills` 内。内置根 `<repo>/skills` MUST 保持只读，任何创建、修改或删除内置 skill 的请求 MUST 被拒绝。写入 MUST 只创建或替换 `<name>/SKILL.md`，MUST NOT 创建 `scripts/`、`references/`、`assets/` 等附加文件，MUST NOT 支持重命名。

#### Scenario: 写入用户根

- **WHEN** 创建名为 `camera-check` 的 skill
- **THEN** 文件落在 `<CONFIG_DIR>/chat_skills/camera-check/SKILL.md`

#### Scenario: 拒绝修改内置 skill

- **WHEN** 请求更新或删除一个只存在于内置根的 skill
- **THEN** 请求失败并返回可读错误，内置文件保持不变

#### Scenario: 拒绝附加文件与重命名

- **WHEN** 请求携带脚本内容或试图把 skill 改名
- **THEN** 请求被拒绝，磁盘不产生新目录或附加文件

### Requirement: 名称与内容校验

服务端 MUST 生成 front matter，调用方 MUST NOT 直接提交 front matter 文本。名称 MUST 匹配 `^[a-zA-Z0-9_-]+$` 且长度不超过 64；描述 MUST 为非空字符串且不超过 500 字符；正文 MUST 为非空 UTF-8 文本、不超过 64 KiB 且不含 NUL。校验失败 MUST 返回可读错误并指出字段，MUST NOT 写入任何文件。

#### Scenario: 合法内容写入

- **WHEN** 名称、描述与正文都满足约束
- **THEN** 生成的 `SKILL.md` 含合法 front matter 与正文，能被现有发现逻辑加载

#### Scenario: 非法名称

- **WHEN** 名称包含斜杠、点号开头或 `..`
- **THEN** 请求被拒绝，错误指出名称不合法，磁盘无变化

#### Scenario: 正文过大

- **WHEN** 正文超过 64 KiB
- **THEN** 请求被拒绝，错误指出大小上限，磁盘无变化

#### Scenario: 描述缺失

- **WHEN** 描述为空或不是字符串
- **THEN** 请求被拒绝，错误指出描述字段

### Requirement: 冲突与不存在语义

`create_skill` MUST 在名称已存在于任一发现根时失败，避免意外遮蔽内置 skill。`update_skill` MUST 只更新用户根中已存在的 skill，不存在时返回 404。`delete_skill` MUST 幂等：用户根中不存在时返回成功；目标只存在于内置根时 MUST 拒绝。删除时若目录中还有 `SKILL.md` 之外的文件，MUST 拒绝并提示手工处理。

#### Scenario: 创建重名

- **WHEN** 用户根或内置根已存在同名 skill
- **THEN** 创建失败并返回冲突错误，原 skill 保持不变

#### Scenario: 更新不存在

- **WHEN** 请求更新一个用户根中不存在的名称
- **THEN** 返回 404，磁盘无变化

#### Scenario: 幂等删除

- **WHEN** 请求删除一个已经不存在于用户根的名称
- **THEN** 返回成功，不产生错误

#### Scenario: 目录含附加文件

- **WHEN** 目标 skill 目录中存在 `SKILL.md` 之外的文件
- **THEN** 删除被拒绝并提示手工清理，目录保持完整

### Requirement: 原子写与失败回滚

写入 MUST 先写同目录临时文件再原子替换，失败时 MUST 保留原 `SKILL.md` 不变且 MUST NOT 留下临时文件。创建失败 MUST NOT 留下空目录。更新与删除失败 MUST NOT 导致内容只写了一半或目录只删了一半。

#### Scenario: 更新原子替换

- **WHEN** 更新一个已有 skill
- **THEN** 旧正文在新正文完整写入后才被替换，过程中不会出现空文件

#### Scenario: 写入失败保留原内容

- **WHEN** 磁盘写入或替换失败
- **THEN** 原 `SKILL.md` 仍可读，临时文件被清理，调用方收到错误

#### Scenario: 创建失败不留目录

- **WHEN** 创建过程中校验或写入失败
- **THEN** 用户根下不留下空 skill 目录

### Requirement: 权限与审批

创建、修改与删除 skill MUST 要求 admin 角色。三个工具 MUST 作为写工具参与现有暂停审批，用户拒绝时 MUST 不执行任何写入。always-allow 策略命中时 MAY 自动执行。工具 MUST NOT 依赖摄像头范围，但 MUST 校验调用者身份与角色。

#### Scenario: 非管理员被拒绝

- **WHEN** 非 admin 用户调用任一 skill 写工具
- **THEN** 调用被拒绝，磁盘无变化

#### Scenario: 审批拒绝

- **WHEN** 管理员在审批卡中选择拒绝
- **THEN** 工具不执行，返回拒绝结果，磁盘无变化

#### Scenario: 始终允许

- **WHEN** 管理员已对 `create_skill` 设置始终允许
- **THEN** 后续创建不再暂停审批，仍执行角色校验

### Requirement: 自动加入与移出启用名单

创建成功后，若 `chat.skills.enabled` 非空，系统 MUST 把新名称加入该列表；删除成功后 MUST 从列表移除。列表为空表示全部启用，无需写入。名单更新 MUST 走现有配置写入的校验与热应用路径，MUST NOT 要求重启。文件写入与名单更新 MUST 保持全有或全无：名单更新失败时创建 MUST 回滚已写文件，删除 MUST 中止且保留文件。

#### Scenario: 新建自动启用

- **WHEN** 启用名单非空且创建成功
- **THEN** 名单包含新名称，下一次 run 的 `enabled_skills` 包含它

#### Scenario: 删除自动移出

- **WHEN** 删除成功
- **THEN** 名单不再包含该名称，下一次 run 不再加载它

#### Scenario: 名单更新失败

- **WHEN** 配置写入失败
- **THEN** 创建回滚文件，删除中止并保留文件，调用方收到可读错误

### Requirement: 写入后下一 run 生效

成功写入后，Frigate 的 skill 发现与下一次 run MUST 看到新内容，MUST NOT 要求重启 Frigate 或 sidecar。发现结果 MUST 反映请求时的目录状态。若 sidecar 未挂载同一用户根，系统 MUST 在设置页或工具结果中给出可读提示，说明该 skill 对 harness 不可见。

#### Scenario: 无需重启

- **WHEN** 创建成功后立即发起下一次对话
- **THEN** 新 skill 出现在发现结果与 `enabled_skills` 中，无需重启任何进程

#### Scenario: 根未共享

- **WHEN** Frigate 与 sidecar 的技能根不一致
- **THEN** 工具结果或设置页提示该 skill 可能只对 Frigate 可见

### Requirement: 审计日志

每次创建、修改、删除尝试 SHALL 记录审计日志，包含操作者、动作、skill 名称与结果；成功记录正文大小，失败记录可读原因。日志 MUST NOT 包含 `SKILL.md` 正文、描述全文或任何凭据。成功使用 info 级别，失败使用 warning 级别。

#### Scenario: 成功审计

- **WHEN** 管理员创建一个 skill
- **THEN** 日志包含操作者、`create`、名称与正文大小，不包含正文内容

#### Scenario: 失败审计

- **WHEN** 校验或写盘失败
- **THEN** 日志包含操作者、动作、名称与失败原因，不包含正文

### Requirement: harness 侧正文可读

所有 harness 实例模式（react 与 deep、readonly 与 full）MUST 能用真实描述展示 skill，并 MUST 能通过 `skill_tool` 读取 `SKILL.md` 正文。只读模式 MUST 仍然只提供读能力，MUST NOT 因修复而获得执行或写入能力。

#### Scenario: react 实例读取描述

- **WHEN** react 实例列出已启用的 skill
- **THEN** 描述来自 front matter，而不是目录占位文本

#### Scenario: 只读实例读取正文

- **WHEN** `deep:readonly` 或 `react:readonly` 调用 `skill_tool`
- **THEN** 返回 `SKILL.md` 正文，且没有暴露写文件或命令执行工具
