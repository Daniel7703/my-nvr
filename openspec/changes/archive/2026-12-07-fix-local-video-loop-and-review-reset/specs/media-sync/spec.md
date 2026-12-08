# Spec Delta

## ADDED Requirements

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
