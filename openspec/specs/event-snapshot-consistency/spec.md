# event-snapshot-consistency Specification

## Purpose

规定事件车牌证据的持久化、缩略图和快照选帧、车牌裁剪图接口、事件详情展示、非法框修复和媒体清理行为，确保事件车牌文本、车牌来源帧和事件图片之间可核验、可解释。

## Requirements

### Requirement: 事件车牌证据原子持久化

系统 SHALL 将事件车牌文本、分数、来源帧时间、来源框、来源类型和冲突标记作为一组完整证据写入事件数据。

事件数据字段 MUST 包括 `recognized_license_plate`、`recognized_license_plate_score`、`plate_frame_time`、`plate_box`、`plate_source`、`plate_conflict`、`plate_variants` 和 `plate_crop`。

`plate_box` MUST 使用与事件 `box` 一致的归一化坐标系。

#### Scenario: 完整证据写入

- **WHEN** 事件获得有效车牌证据
- **THEN** 系统 MUST 一次性写入车牌文本、分数、帧时间、车牌框和来源类型
- **AND** MUST NOT 只写入车牌文本而遗漏帧时间或车牌框

#### Scenario: 部分证据

- **WHEN** 车牌证据缺少帧时间或车牌框
- **THEN** 系统 MUST 拒绝写入该证据
- **AND** MUST 记录警告
- **AND** MUST 保留已有的完整证据

#### Scenario: 空证据

- **WHEN** 当前更新没有车牌证据
- **THEN** 系统 MUST NOT 清空已有的完整车牌证据

#### Scenario: 来源类型

- **WHEN** `plate_frame_time` 与 `snapshot_frame_time` 相差小于等于 0.5 秒
- **THEN** `plate_source` MUST 为 `snapshot`
- **WHEN** 相差超过 0.5 秒
- **THEN** `plate_source` MUST 为 `best_observation`

#### Scenario: 旧事件

- **WHEN** 事件没有新增车牌证据字段
- **THEN** 系统 MUST 按现有行为展示
- **AND** MUST NOT 显示空白车牌裁剪图或错误时间

### Requirement: 事件车牌稳定更新

系统 SHALL 保证事件车牌在事件生命周期内稳定更新，不允许后续无关车辆静默覆盖。

#### Scenario: 车牌变更

- **WHEN** 事件车牌代表发生变化
- **THEN** 车牌文本、分数、帧时间、车牌框和车牌裁剪图 MUST 一起更新
- **AND** MUST NOT 出现文本来自新车牌而时间或框来自旧车牌的状态

#### Scenario: 冲突车牌

- **WHEN** 事件检测到与已确认车牌编辑距离大于 2 的强冲突车牌
- **THEN** 事件车牌 MUST 保持已确认值
- **AND** MUST 设置 `plate_conflict=true`
- **AND** 事件详情 MUST 显示冲突提示

### Requirement: 缩略图与快照选帧

系统 SHALL 在选择事件缩略图和快照帧时优先考虑车牌可见性。

当事件存在有效车牌证据时，系统 MUST 优先选择车牌可见且车辆可用的帧。当前帧有车牌观测时，系统 MUST NOT 仅因后续帧车辆面积更大就替换为车牌不可见的帧。

#### Scenario: 当前帧无车牌，新帧有车牌

- **WHEN** 当前缩略图帧没有车牌观测，新帧有有效车牌观测且车辆可用
- **THEN** 系统 MUST 选择新帧

#### Scenario: 当前帧有车牌，新帧无车牌

- **WHEN** 当前缩略图帧有车牌观测，新帧没有车牌观测
- **THEN** 系统 MUST 保持当前帧
- **AND** MUST NOT 仅因为新帧车辆更大而替换

#### Scenario: 车辆可用性例外

- **WHEN** 当前车牌帧车辆贴边、严重裁切或面积低于最小快照面积，且新帧车辆面积大于当前帧 1.5 倍
- **THEN** 系统 MAY 替换为无车牌帧
- **AND** 车牌证据和车牌裁剪图 MUST 保留

#### Scenario: 两帧都有车牌

- **WHEN** 当前帧和新帧都有车牌观测
- **THEN** 系统 MUST 沿用属性、分数和面积的现有比较规则

#### Scenario: 事件没有车牌

- **WHEN** 事件没有任何有效车牌证据
- **THEN** 系统 MUST 使用现有分数和面积规则选择缩略图
- **AND** MUST NOT 引入车牌偏好

### Requirement: 缩略图和快照同帧

系统 SHALL 保证事件缩略图和 clean snapshot 来自同一个选中帧。

#### Scenario: 同一帧

- **WHEN** 系统写入缩略图和 clean snapshot
- **THEN** 两者 MUST 使用相同的 `thumbnail_data.frame_time`
- **AND** MUST 使用相同的车辆框和区域

#### Scenario: 车牌来自另一帧

- **WHEN** 最终事件车牌来自与快照不同的帧
- **THEN** 系统 MUST 保留 `snapshot_frame_time` 不变
- **AND** MUST 通过 `plate_frame_time`、`plate_source` 和车牌裁剪图说明车牌来源

### Requirement: 车牌裁剪图持久化

系统 SHALL 为有车牌的事件保存最佳车牌裁剪图。

文件路径 MUST 为 `CLIPS_DIR/{camera}-{event_id}-plate.webp`。图片 MUST 使用原始车牌裁剪，不得叠加车牌框或时间戳。

#### Scenario: 有车牌事件

- **WHEN** 事件结束且存在有效车牌证据
- **THEN** 系统 MUST 保存最佳车牌裁剪图
- **AND** 数据库 `plate_crop` MUST 记录相对文件名

#### Scenario: 无车牌事件

- **WHEN** 事件没有有效车牌证据
- **THEN** 系统 MUST NOT 创建车牌裁剪图
- **AND** `plate_crop` MUST 为空

#### Scenario: 最佳观测不可用

- **WHEN** 最佳车牌观测的图像不可用
- **THEN** 系统 MUST 回退到事件中分数最高且未贴边的车牌裁剪
- **AND** 如果仍然不可用，MUST NOT 写入损坏文件

#### Scenario: 图片质量

- **WHEN** 系统保存车牌裁剪图
- **THEN** 图片质量 MUST 使用 `snapshots.quality`

### Requirement: 车牌裁剪图接口

系统 SHALL 提供事件车牌裁剪图接口 `GET /api/events/{event_id}/plate.jpg`。

接口 MUST 支持 `height` 和 `quality` 参数。权限 MUST 与事件快照一致，并校验事件所属相机的访问权限。

#### Scenario: 图片存在

- **WHEN** 有权限的用户请求存在的车牌裁剪图
- **THEN** 系统 MUST 返回 200 和图片内容
- **AND** MUST 应用 `height` 和 `quality` 参数

#### Scenario: 图片不存在

- **WHEN** 事件没有车牌裁剪图
- **THEN** 系统 MUST 返回 404
- **AND** 前端 MUST 隐藏图片区域

#### Scenario: 无权限

- **WHEN** 用户没有事件所属相机的访问权限
- **THEN** 系统 MUST 返回 403

#### Scenario: 事件不存在

- **WHEN** 请求的事件 ID 不存在
- **THEN** 系统 MUST 返回 404

#### Scenario: 路径安全

- **WHEN** 系统根据事件 ID 构造车牌裁剪图路径
- **THEN** MUST 只使用数据库事件字段
- **AND** MUST NOT 接受用户提供的文件路径片段

### Requirement: 事件详情展示车牌证据

系统 SHALL 在事件详情中展示车牌文本、分数、车牌裁剪图、识别时间和冲突状态。

#### Scenario: 同帧车牌

- **WHEN** `plate_source=snapshot`
- **THEN** 事件详情 MUST 显示车牌文本和车牌裁剪图
- **AND** 不要求显示额外时间提示

#### Scenario: 跨帧车牌

- **WHEN** `plate_source=best_observation` 或 `plate_frame_time` 与 `snapshot_frame_time` 相差超过 0.5 秒
- **THEN** 事件详情 MUST 显示“车牌识别于 HH:MM:SS”
- **AND** MUST 显示车牌裁剪图，避免用户把车牌文本误认为来自当前快照

#### Scenario: 车牌冲突

- **WHEN** `plate_conflict=true`
- **THEN** 事件详情 MUST 显示冲突提示
- **AND** MUST 保持已确认车牌文本
- **AND** MUST NOT 在提示中把冲突车牌显示为最终车牌

#### Scenario: 无车牌裁剪图

- **WHEN** 事件有车牌文本但没有 `plate_crop`
- **THEN** 事件详情 MUST 只显示文本、分数和可用时间
- **AND** MUST NOT 显示破图或空白占位

#### Scenario: 旧事件

- **WHEN** 事件没有新增字段
- **THEN** 事件详情 MUST 保持现有展示
- **AND** MUST NOT 显示新增区块

### Requirement: 非法框修复与渲染容错

系统 SHALL 在写入和渲染事件框之前做坐标排序和边界限制。

#### Scenario: 反向框写入

- **WHEN** 事件框满足 `x2 < x1` 或 `y2 < y1`
- **THEN** 系统 MUST 交换坐标使其有效
- **AND** MUST 将坐标限制在画面范围内

#### Scenario: 无效框

- **WHEN** 修复后的框宽或高小于 1 像素
- **THEN** 系统 MUST 不写入该框
- **AND** MUST 记录警告

#### Scenario: 历史反向框

- **WHEN** 用户查看已存在的反向框事件
- **THEN** 快照接口 MUST 返回 200
- **AND** MUST 在裁剪和画框前修复坐标
- **AND** MUST NOT 因历史数据返回 500

#### Scenario: 车牌框

- **WHEN** 系统写入 `plate_box`
- **THEN** MUST 使用与事件 `box` 相同的归一化坐标和修复规则

### Requirement: 事件媒体清理

系统 SHALL 在删除事件和事件过期时清理车牌裁剪图。

#### Scenario: 手动删除事件

- **WHEN** 用户删除有车牌裁剪图的事件
- **THEN** 系统 MUST 删除 `{camera}-{event_id}-plate.webp`

#### Scenario: 事件过期

- **WHEN** 清理任务删除过期事件
- **THEN** 系统 MUST 同步删除车牌裁剪图

#### Scenario: 删除失败

- **WHEN** 车牌裁剪图删除失败
- **THEN** 系统 MUST 记录警告
- **AND** MUST 继续删除数据库事件
- **AND** MUST NOT 因文件删除失败阻止事件删除

#### Scenario: 孤儿文件

- **WHEN** 启动清理发现 `{camera}-{event_id}-plate.webp` 对应的事件不存在
- **THEN** 系统 MAY 删除该文件
- **AND** MUST 只删除符合车牌裁剪图命名规则的文件
