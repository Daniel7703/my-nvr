# Spec Delta

## Purpose

为智能体设置界面增加只读的 skill 发现结果接口，使管理员可以查看已安装 skill 的名称、描述、来源和加载问题，同时保持现有 skill 目录布局、发现优先级和按名字启用语义不变。

## ADDED Requirements

### Requirement: 管理界面可读取 skill 发现结果

系统 SHALL 提供仅管理员可访问的只读接口，返回当前 skill 发现根中的有效 skill 和加载失败的 skill。每个有效 skill MUST 包含名称、描述和来源（内置或用户）；每个失败项 MUST 包含可读问题原因。接口 MUST NOT 返回 `SKILL.md` 正文、脚本内容、配置根内容、密钥或数据库信息。

接口 MUST 使用现有 skill 发现根和优先级，MUST 反映请求时的当前目录状态。新增、删除或修改 skill 后，下一次请求 MUST 能看到变化，MUST NOT 要求重启 myVision。单个 skill 无效 MUST NOT 让整个列表失败；其他有效 skill MUST 继续返回。非管理员请求 MUST 返回 403。

#### Scenario: 返回有效和失败项

- **WHEN** 管理员请求 skill 发现结果
- **THEN** 系统 MUST 返回所有有效 skill 的名称、描述和来源
- **AND** MUST 返回加载失败项及可读原因
- **AND** MUST NOT 因一个失败项而省略其他有效 skill

#### Scenario: 反映最新目录状态

- **WHEN** 管理员新增、删除或修改 skill 后再次请求
- **THEN** 返回结果 MUST 反映最新发现状态
- **AND** MUST NOT 要求重启 myVision 或 sidecar

#### Scenario: 不暴露 skill 内容

- **WHEN** 管理员请求 skill 发现结果
- **THEN** 响应 MUST NOT 包含 `SKILL.md` 正文、脚本内容或配置根内容
- **AND** MUST NOT 包含密钥、数据库或其他敏感文件内容

#### Scenario: 非管理员请求

- **WHEN** 非管理员用户请求 skill 发现结果
- **THEN** 系统 MUST 返回 403
- **AND** MUST NOT 返回 skill 名称、描述或问题详情
