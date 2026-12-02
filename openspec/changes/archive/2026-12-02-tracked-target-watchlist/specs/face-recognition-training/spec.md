# face-recognition-training Specification

## ADDED Requirements

### Requirement: 被追踪目标引用的人脸集合受保护

系统 SHALL 阻止删除或重命名仍被追踪目标引用的人脸集合，避免追踪目标静默失效。

#### Scenario: 删除被引用的人脸集合

- **WHEN** 管理员删除一个仍被至少一个追踪目标引用的人脸集合
- **THEN** 系统 MUST 拒绝该请求并返回冲突错误
- **AND** 系统 MUST 提示先停用或删除关联的追踪目标
- **AND** 人脸集合 MUST 保持不变

#### Scenario: 重命名被引用的人脸集合

- **WHEN** 管理员重命名一个仍被至少一个追踪目标引用的人脸集合
- **THEN** 系统 MUST 拒绝该请求并返回冲突错误
- **AND** 系统 MUST 提示先处理关联的追踪目标
- **AND** 人脸集合名称 MUST 保持不变

#### Scenario: 删除未被引用的人脸集合

- **WHEN** 管理员删除或重命名一个没有被任何追踪目标引用的人脸集合
- **THEN** 系统 MUST 按原有行为完成操作

#### Scenario: 解除引用后删除

- **WHEN** 管理员先删除或停用所有引用该人脸集合的追踪目标
- **THEN** 系统 MUST 允许随后删除或重命名该人脸集合
