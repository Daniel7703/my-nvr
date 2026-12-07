# Spec Delta

## Purpose

扩展现有媒体同步重置模式，使重置范围覆盖浏览页事件记录和人脸近期识别记录。新增类型必须完整删除对应文件和记录，同时保护未选择的媒体、已注册人脸和人脸训练图。

## ADDED Requirements

### Requirement: 重置事件浏览记录

重置任务 SHALL 支持 `events` 媒体类型。选择该类型时，系统 MUST 删除全部 `Event` 记录，并删除以这些事件为来源的 `Timeline`、`TrackedTargetHit`、事件快照、事件缩略图、车牌裁剪文件和事件向量数据。删除完成后，浏览页 MUST 不再列出这些事件。

#### Scenario: 重置事件记录

- **WHEN** 重置类型包含 `events`
- **THEN** 系统 MUST 删除全部 `Event` 行
- **AND** 系统 MUST 删除 `Timeline` 中 `source_id` 指向这些事件的行
- **AND** 系统 MUST 删除 `TrackedTargetHit` 中 `event_id` 指向这些事件的行
- **AND** 系统 MUST 删除这些事件的快照、清洗快照、车牌裁剪和缩略图文件
- **AND** 系统 MUST 删除这些事件的缩略图和描述向量数据
- **AND** 浏览页 MUST 不再列出这些事件

#### Scenario: 重置全部包含事件记录

- **WHEN** 重置类型包含 `all`
- **THEN** 系统 MUST 执行 `events` 的完整删除范围
- **AND** 事件记录的删除结果 MUST 计入总计

#### Scenario: 仅重置事件记录时保护其他媒体

- **WHEN** 重置类型只包含 `events`
- **THEN** 系统 MUST 保留 `ReviewSegment` 和 `UserReviewStatus`
- **AND** 系统 MUST 保留全部 `Recordings`、`Previews`、`Export`、`ExportCase` 记录
- **AND** 系统 MUST 保留已注册人脸目录、人脸训练图和人脸 `TrackedTarget` 定义
- **AND** 系统 MUST 保留 `clips/faces/train` 下的近期人脸识别记录

### Requirement: 重置人脸近期识别记录

重置任务 SHALL 支持 `face_attempts` 媒体类型。选择该类型时，系统 MUST 删除 `clips/faces/train` 下的全部近期识别尝试文件，并 MUST 保留 `clips/faces` 下的已注册人脸目录、人脸训练图和 `TrackedTarget` 人脸定义。

#### Scenario: 重置近期人脸识别记录

- **WHEN** 重置类型包含 `face_attempts`
- **THEN** 系统 MUST 删除 `clips/faces/train` 下的全部文件
- **AND** 系统 MUST NOT 删除已注册人脸目录及其中的图片
- **AND** 系统 MUST NOT 删除 `TrackedTarget` 中的人脸定义
- **AND** 结果 MUST 报告该类型删除的文件数、记录数 0 和跳过数 0

#### Scenario: 重置全部包含近期人脸识别记录

- **WHEN** 重置类型包含 `all`
- **THEN** 系统 MUST 执行 `face_attempts` 的完整删除范围
- **AND** 近期人脸识别记录的删除结果 MUST 计入总计

#### Scenario: 近期识别记录被后续识别重新创建

- **WHEN** 重置完成后人脸识别继续运行
- **THEN** 新的识别尝试 MAY 重新写入 `clips/faces/train`
- **AND** 重置任务 MUST NOT 持续监视或自动删除重置后新产生的记录
