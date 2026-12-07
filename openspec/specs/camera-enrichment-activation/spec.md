# camera-enrichment-activation Specification

## Purpose

明确脸识别和车牌识别的全局总开关与摄像头级启用关系，使全局启用只提供能力上限，摄像头必须显式选择启用后才加载模型并产生结果。

## Requirements

### Requirement: 全局开关不自动启用摄像头

全局 `face_recognition.enabled` 和 `lpr.enabled` SHALL 只作为总开关。摄像头级 `enabled` MUST 保持默认 `false`，且 MUST NOT 从全局配置继承或由全局 `true` 自动改写。

#### Scenario: 全局启用但摄像头未配置

- **WHEN** 全局 `face_recognition.enabled` 或 `lpr.enabled` 为 `true`
- **AND** 某个摄像头没有配置对应的 `enabled`
- **THEN** 该摄像头的 `enabled` MUST 解析为 `false`
- **AND** 系统 MUST NOT 为该摄像头加载对应模型或执行推理

#### Scenario: 摄像头显式关闭

- **WHEN** 全局开关为 `true`，但摄像头显式配置 `enabled: false`
- **THEN** 该摄像头 MUST 保持关闭
- **AND** 全局开关 MUST NOT 覆盖该值

### Requirement: 摄像头启用仍受全局总开关约束

摄像头显式启用脸识别或车牌识别时，系统 MUST 要求对应的全局总开关为 `true`。否则配置校验 MUST 失败，并指出缺失的全局开关和目标摄像头。

#### Scenario: 摄像头启用但全局关闭

- **WHEN** 摄像头配置 `face_recognition.enabled: true` 或 `lpr.enabled: true`
- **AND** 对应的全局开关为 `false`
- **THEN** 配置校验 MUST 失败
- **AND** 错误信息 MUST 指出需要先启用全局开关

#### Scenario: 全局和摄像头均启用

- **WHEN** 全局开关为 `true`，且摄像头显式配置 `enabled: true`
- **THEN** 配置校验 MUST 通过
- **AND** 该摄像头 SHALL 获得对应的脸识别或车牌识别能力

### Requirement: 非启用字段继续继承

脸识别和车牌识别的非 `enabled` 调参字段 SHALL 继续按现有规则从全局继承到摄像头，除非摄像头显式覆盖。继承字段 MUST 包括 `min_area`、`expire_time`、`enhancement` 和 `format` 中适用于该能力的字段。

#### Scenario: 调参字段继承

- **WHEN** 全局配置设置了 `face_recognition.min_area` 或 `lpr` 的调参字段
- **AND** 摄像头没有覆盖该字段
- **THEN** 摄像头 SHALL 使用全局值

#### Scenario: 摄像头覆盖调参字段

- **WHEN** 摄像头显式配置了某个调参字段
- **THEN** 摄像头配置 MUST 优先于全局值
- **AND** 未覆盖的其他调参字段仍 SHALL 继承全局值

### Requirement: 运行时按摄像头启用状态加载模型

只有全局总开关和摄像头级 `enabled` 同时为 `true` 时，系统才 SHALL 为该摄像头加载 ArcFace 或 LPR 模型并执行推理。摄像头级 `enabled` 为 `false` 时，系统 MUST NOT 为该摄像头编译模型、加载模型或执行推理。

#### Scenario: 多摄像头只有部分启用

- **WHEN** 全局开关为 `true`，摄像头 A 显式启用而摄像头 B 未启用
- **THEN** 系统 SHALL 只为摄像头 A 加载对应模型并执行推理
- **AND** MUST NOT 为摄像头 B 加载模型或产生脸/车牌结果

#### Scenario: 没有摄像头启用

- **WHEN** 全局开关为 `true`，但没有任何摄像头显式启用对应能力
- **THEN** 系统 MUST NOT 加载 ArcFace 或 LPR 模型
- **AND** MUST NOT 因全局开关而启动对应推理

### Requirement: 配置界面和文档说明显式启用

配置界面和文档 SHALL 说明全局启用不会自动启用摄像头，并 SHALL 提供摄像头级启用入口或配置示例。摄像头已关闭但全局已启用时，界面或诊断 MUST 清楚说明该摄像头不会产生对应结果。

#### Scenario: 全局启用但摄像头关闭

- **WHEN** 用户查看全局已启用、但摄像头未启用的脸识别或车牌识别配置
- **THEN** 界面或诊断 MUST 说明该摄像头不会产生对应结果
- **AND** MUST 提供启用该摄像头的方式或配置指引

#### Scenario: 文档说明迁移

- **WHEN** 用户查阅脸识别或车牌识别配置文档
- **THEN** 文档 MUST 说明摄像头级 `enabled` 是显式选择
- **AND** MUST 说明依赖旧继承行为的部署需要为摄像头添加 `enabled: true`
