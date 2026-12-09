# chat-agent-skills Specification

## Purpose

定义运行时 skill 的目录布局与格式、发现根与优先级、渐进披露、按名字启用、权限边界与热重载，使聊天助手可以按需加载项目内与用户自建的技能包。

## Requirements

### Requirement: skill 目录布局与格式
skill SHALL 是目录包 `<name>/SKILL.md`。front matter MUST 含 `name` 与 `description`，skill 名 MUST 取自目录名。目录中 MAY 包含 `scripts/`、`references/`、`assets/` 子目录。

#### Scenario: 合法 skill 被发现
- **WHEN** skill 根下存在含 `name` 与 `description` 的 `<name>/SKILL.md`
- **THEN** 系统 MUST 发现该 skill 并使用目录名作为 skill 名

#### Scenario: 缺少 description 时给出可读错误
- **WHEN** 某个 `SKILL.md` 的 front matter 缺少 `description`
- **THEN** 系统 MUST 拒绝加载该 skill 并给出可读错误，MUST NOT 中断其他 skill 的加载

### Requirement: 内置与用户两套发现根
系统 SHALL 支持内置 skill 根（随镜像）与用户 skill 根（配置目录下的专用子目录）。同名冲突时 MUST 有确定的优先级，并 MUST 在日志中记录解析结果。

#### Scenario: 用户 skill 覆盖内置同名
- **WHEN** 用户根与内置根存在同名 skill
- **THEN** 系统 MUST 按确定的优先级选择其中一个并记录解析结果

#### Scenario: 只有内置 skill 时正常使用
- **WHEN** 用户根不存在或为空
- **THEN** 系统 MUST 正常使用内置 skill

### Requirement: skill 渐进披露
系统 SHALL 只把 skill 的名称与描述常驻上下文。`SKILL.md` 正文 MUST 在智能体显式加载时才进入上下文。

#### Scenario: 未加载时只占元数据
- **WHEN** 某 skill 已被发现但未被加载
- **THEN** 上下文中 MUST 只包含该 skill 的名称与描述

#### Scenario: 加载后正文进入上下文
- **WHEN** 智能体显式加载某个 skill
- **THEN** 该 skill 的 `SKILL.md` 正文 MUST 进入上下文

### Requirement: 按名字启用 skill
系统 SHALL 支持按名字启用 skill 集合。未启用的 skill MUST NOT 出现在上下文或工具列表中。

#### Scenario: 只启用部分 skill
- **WHEN** 配置只启用部分 skill 名字
- **THEN** 上下文与工具列表 MUST 只包含被启用的 skill

#### Scenario: 未启用任何 skill
- **WHEN** 配置未启用任何 skill
- **THEN** 系统 MUST NOT 向智能体暴露任何 skill

### Requirement: 只读模式不提供执行能力
只读模式下 skill MUST NOT 获得命令或代码执行能力，只提供读文件能力。完全权限模式下系统 MAY 提供执行能力。

#### Scenario: 只读模式拒绝执行
- **WHEN** run 权限模式为只读且智能体尝试执行命令或代码
- **THEN** 系统 MUST 拒绝该操作

#### Scenario: 完全权限模式允许执行
- **WHEN** run 权限模式为完全权限且 skill 请求执行脚本
- **THEN** 系统 MUST 允许该执行

### Requirement: skill 路径穿越防护
skill 加载 MUST 拒绝绝对路径与 `..` 越界访问，MUST NOT 读取 skill 根以外的文件。

#### Scenario: 越界路径被拒绝
- **WHEN** 智能体尝试加载包含 `..` 或绝对路径的 skill 资源
- **THEN** 系统 MUST 拒绝该请求

#### Scenario: 根内相对路径可读
- **WHEN** 智能体加载 skill 根内的相对路径资源
- **THEN** 系统 MUST 允许该读取

### Requirement: skill 热重载
skill 根新增、删除或修改 front matter 后，系统 SHALL 在后续 run 中生效，MUST NOT 要求重启服务。

#### Scenario: 新增 skill 后下一个 run 可用
- **WHEN** 用户在 skill 根新增一个合法 skill
- **THEN** 之后创建的 run MUST 能发现并加载该 skill

#### Scenario: 删除 skill 后不再出现
- **WHEN** 用户从 skill 根删除一个 skill
- **THEN** 之后创建的 run MUST NOT 再暴露该 skill

### Requirement: 只向 harness 挂专用 skill 目录
挂给 harness 的 skill 目录 MUST 是专用目录，MUST NOT 暴露包含密钥或数据库的配置根。

#### Scenario: 挂载只包含专用 skill 目录
- **WHEN** 部署时为 harness 配置卷挂载
- **THEN** 挂载内容 MUST 只包含专用 skill 目录

#### Scenario: 拒绝把配置根当作 skill 根
- **WHEN** 配置试图把包含密钥或数据库的配置根声明为 skill 根
- **THEN** 系统 MUST 拒绝该配置
