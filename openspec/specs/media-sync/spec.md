# media-sync Specification

## Purpose

规定媒体同步页面的重置模式、删除前风险确认、按媒体类型彻底删除文件与数据库引用，以及导出保护和结果报告行为。

## Requirements

### Requirement: 重置模式与普通选项互斥

媒体同步页面 SHALL 提供重置模式开关。开启重置模式时，试运行、强制执行和详细模式 MUST 自动关闭并不可操作；关闭重置模式后，这三项 MUST 保持关闭并恢复可操作。

#### Scenario: 开启重置模式

- **WHEN** 用户在媒体同步页面开启重置模式
- **THEN** 试运行、强制执行和详细模式 MUST 变为关闭状态
- **AND** 这三个开关 MUST 不可操作
- **AND** 页面 MUST 明确提示重置模式会永久删除所选媒体

#### Scenario: 关闭重置模式

- **WHEN** 用户关闭重置模式
- **THEN** 试运行、强制执行和详细模式 MUST 保持关闭
- **AND** 这三个开关 MUST 恢复可操作

#### Scenario: 任务运行中

- **WHEN** 媒体同步任务处于排队或运行状态
- **THEN** 重置模式开关 MUST 不可操作

### Requirement: 删除前风险确认

重置模式下点击“开始同步”时，系统 SHALL 先显示风险确认对话框，列出所选媒体类型，说明将永久删除对应文件和数据库记录/引用且不可撤销。只有用户确认后才可提交请求。

#### Scenario: 显示风险确认

- **WHEN** 重置模式已开启且用户点击“开始同步”
- **THEN** 系统 MUST 显示包含所选媒体类型的确认对话框
- **AND** 对话框 MUST 说明删除不可撤销
- **AND** 确认按钮 MUST 使用破坏性操作样式

#### Scenario: 取消确认

- **WHEN** 用户在风险确认对话框中取消
- **THEN** 系统 MUST NOT 发送媒体同步请求
- **AND** 页面 MUST 保持重置模式和媒体类型选择不变

#### Scenario: 确认删除

- **WHEN** 用户在风险确认对话框中确认
- **THEN** 系统 MUST 提交 `reset=true` 且 `dry_run=false`、`force=false`、`verbose=false` 的同步请求
- **AND** 所选媒体类型 MUST 原样提交

### Requirement: 重置请求校验与权限

`POST /api/media/sync` SHALL 接受 `reset` 布尔字段。`reset=true` 时，请求 MUST 同时满足 `dry_run=false`、`force=false`、`verbose=false`，否则系统 MUST 返回 422 且不得创建任务；该端点 MUST 继续仅允许管理员调用。

#### Scenario: 合法重置请求

- **WHEN** 管理员提交 `reset=true`、三个普通选项均为 false 且媒体类型合法
- **THEN** 系统 MUST 创建重置任务并返回 202
- **AND** 后续任务状态 MUST 包含 `reset=true`

#### Scenario: 互斥参数冲突

- **WHEN** 请求包含 `reset=true` 且任一普通选项为 true
- **THEN** 系统 MUST 返回 422
- **AND** MUST NOT 创建或启动任务

#### Scenario: 非管理员调用

- **WHEN** 非管理员用户提交重置请求
- **THEN** 系统 MUST 拒绝请求
- **AND** MUST NOT 删除任何文件或数据库记录

### Requirement: 按媒体类型彻底删除

重置任务 SHALL 忽略孤立文件判定和安全阈值，删除所选媒体类型的全部符合条件文件，并清理对应数据库记录或引用。重置 `all` 时 MUST 覆盖所有媒体类型。

#### Scenario: 重置事件快照

- **WHEN** 重置类型包含 `event_snapshots`
- **THEN** 系统 MUST 删除全部事件快照文件
- **AND** 系统 MUST 将相关事件的 `has_snapshot` 置为 false
- **AND** 事件本身 MUST 保留

#### Scenario: 重置事件缩略图

- **WHEN** 重置类型包含 `event_thumbnails`
- **THEN** 系统 MUST 删除全部事件缩略图文件
- **AND** 系统 MUST 清空相关事件的缩略图字段
- **AND** 事件本身 MUST 保留

#### Scenario: 重置核查缩略图

- **WHEN** 重置类型包含 `review_thumbnails`
- **THEN** 系统 MUST 删除全部核查缩略图文件
- **AND** 系统 MUST 删除全部核查记录及用户核查状态，包括尚未结束的核查记录

#### Scenario: 重置预览

- **WHEN** 重置类型包含 `previews`
- **THEN** 系统 MUST 删除全部预览文件
- **AND** 系统 MUST 删除对应预览记录

#### Scenario: 重置导出

- **WHEN** 重置类型包含 `exports`
- **THEN** 系统 MUST 删除全部导出视频和缩略图文件
- **AND** 系统 MUST 删除对应导出记录
- **AND** 导出案例 MUST 保留

#### Scenario: 重置录像

- **WHEN** 重置类型包含 `recordings`
- **THEN** 系统 MUST 删除全部录像文件和 `Recordings` 记录，包括正在写入的录像段
- **AND** 系统 MUST 将所有事件的 `has_clip` 置为 false
- **AND** 事件本身 MUST 保留
- **AND** 录像目录结构 MUST 保持可继续写入

### Requirement: 导出保护与结果报告

重置任务 SHALL 跳过进行中的导出，并在结果中报告跳过数量；录像和核查记录（包括进行中的项）MUST 全部删除，不因活动状态保留。重置结果 MUST 按媒体类型和总计返回删除文件数、删除记录数、跳过数、释放空间和错误信息。

#### Scenario: 跳过进行中的导出

- **WHEN** 重置范围内存在 `in_progress=true` 的导出
- **THEN** 系统 MUST 保留该导出及其视频和缩略图文件
- **AND** 结果 MUST 增加对应的跳过计数

#### Scenario: 部分删除失败

- **WHEN** 某个文件或数据库记录删除失败
- **THEN** 系统 MUST 继续处理其他媒体类型
- **AND** 结果 MUST 在对应媒体类型下记录错误
- **AND** 已成功删除的数量和空间 MUST 按实际结果统计

#### Scenario: 页面展示重置结果

- **WHEN** 当前任务为重置任务且已完成
- **THEN** 页面 MUST 显示重置模式标识
- **AND** 页面 MUST 使用“已删除文件”“已删除记录”“已跳过”等重置专用标签展示结果
- **AND** 页面 MUST NOT 把重置结果标记为孤立文件清理结果

### Requirement: 普通同步语义保持不变

`reset=false` 或未提供 `reset` 时，媒体同步 MUST 继续只删除数据库未引用的孤立文件，并继续遵守 50% 安全阈值、试运行、强制执行和详细模式语义。

#### Scenario: 未启用重置

- **WHEN** 用户未开启重置模式并点击“开始同步”
- **THEN** 系统 MUST 使用现有孤立文件同步流程
- **AND** MUST NOT 删除仍被数据库引用的媒体文件
- **AND** 试运行、强制执行和详细模式 MUST 按现有方式生效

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

### Requirement: 核查重置与维护器状态同步

当媒体重置删除 `review_thumbnails` 时，系统 SHALL 在删除全部 Review 记录和用户 Review 状态后通知 Review maintainer。maintainer MUST 清除每个摄像头的活动 Review 段、pending detections、indefinite events 和最近分类状态，向对应摄像头发送 `review_status` 为 `NONE`，并请求 dispatcher 删除重置前活动段或待处理段对应的 Review ID。删除操作 MUST 幂等；重置完成后创建的 Review 段 MUST 保留。重置 MUST 继续删除全部 Review 记录，包括进行中的记录，MUST NOT 因活动状态保留记录。

#### Scenario: 重置时存在活动 Review 段

- **WHEN** 媒体重置删除 `review_thumbnails`，且某个摄像头存在活动 Review 段
- **THEN** 系统删除全部 Review 记录、用户 Review 状态和缩略图
- **AND** maintainer 清除该活动段和待处理状态
- **AND** 向该摄像头发送 `review_status` 为 `NONE`
- **AND** 该旧 Review ID 不会在重置后重新出现在数据库中

#### Scenario: 重置与写库竞态

- **WHEN** maintainer 在重置期间尝试更新旧 Review 段
- **THEN** 重置完成后旧 ID 的 Review 记录 MUST 被删除
- **AND** 重置完成后新创建的 Review 段 MUST 保留

#### Scenario: 没有活动 Review 段

- **WHEN** 媒体重置删除 `review_thumbnails`，且没有活动 Review 段
- **THEN** 系统仍删除全部 Review 记录、用户 Review 状态和缩略图
- **AND** maintainer 的清空操作成功完成且不报错

### Requirement: 媒体同步状态区域仅在任务完成后显示

媒体同步设置页右侧状态区域 SHALL 默认隐藏。当前任务不存在、处于排队或运行中时，页面 MUST NOT 显示状态标题、状态、起止时间、结果或错误。任务进入成功、失败或取消等终态后，页面 MUST 显示状态区域，并保留该任务的起止时间、结果或错误；提交新的同步任务后 MUST 再次隐藏，直到新任务完成。该行为 MUST 同时适用于普通同步和重置模式。

#### Scenario: 从未执行同步

- **WHEN** 用户打开媒体同步设置页且没有任何同步任务
- **THEN** 右侧状态区域 MUST 完全隐藏
- **AND** MUST NOT 显示“状态”标题或“未运行”文案

#### Scenario: 任务排队中

- **WHEN** 同步任务已提交并处于排队状态
- **THEN** 右侧状态区域 MUST 保持隐藏
- **AND** MUST NOT 显示状态、起止时间或结果

#### Scenario: 任务运行中

- **WHEN** 同步任务处于运行状态
- **THEN** 右侧状态区域 MUST 保持隐藏
- **AND** MUST NOT 提前展示未完成的同步结果

#### Scenario: 任务成功完成

- **WHEN** 同步任务进入成功状态
- **THEN** 右侧状态区域 MUST 显示
- **AND** MUST 显示状态标题、成功状态、起止时间和可用结果

#### Scenario: 任务失败完成

- **WHEN** 同步任务进入失败状态
- **THEN** 右侧状态区域 MUST 显示
- **AND** MUST 显示状态标题、失败状态、起止时间和错误信息
- **AND** 存在部分结果时 MUST 显示部分结果

#### Scenario: 任务取消完成

- **WHEN** 同步任务进入取消状态
- **THEN** 右侧状态区域 MUST 显示
- **AND** MUST 显示状态标题、取消状态和已有起止时间

#### Scenario: 新任务提交后重新隐藏

- **WHEN** 用户在上一次同步完成后提交新的同步任务
- **THEN** 右侧状态区域 MUST 在新任务排队或运行期间隐藏
- **AND** MUST NOT 继续展示上一次任务的状态或结果

#### Scenario: 重置模式任务

- **WHEN** 用户在重置模式下提交同步任务
- **THEN** 状态区域 MUST 遵循相同的完成后显示规则
- **AND** 任务完成后 MUST 继续展示重置专用结果标签
