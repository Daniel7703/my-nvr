# face-plate-runtime-accuracy Specification

## Purpose

规定人脸与车牌运行时识别准确率的诊断、风险提示和夜间调优要求，帮助用户定位 detect 流分辨率、相机成像和阈值配置问题。

## Requirements

### Requirement: 运行时准确率诊断

系统 SHALL 提供按相机的人脸与车牌运行时准确率诊断，展示 detect 流分辨率、启停状态、目标像素尺寸估算、关键阈值和夜间成像风险。

#### Scenario: 诊断信息

- **WHEN** 用户打开某相机的人脸或车牌准确率诊断
- **THEN** 系统 MUST 显示 detect 流的宽度、高度和帧率
- **AND** 系统 MUST 显示人脸与车牌识别的启停状态
- **AND** 系统 MUST 显示最小目标面积、识别阈值和模糊过滤状态
- **AND** 系统 MUST 根据 detect 分辨率估算目标在画面中的像素尺寸

#### Scenario: 人脸未按相机启用

- **WHEN** 全局人脸识别已启用但某相机未启用
- **THEN** 系统 MUST 明确提示该相机不会产生人脸识别结果
- **AND** 系统 MUST 提供启用该相机人脸识别的入口或配置指引

#### Scenario: detect 分辨率不足

- **WHEN** detect 分辨率低于建议值或估算的人脸、车牌像素尺寸低于阈值
- **THEN** 系统 MUST 提示提高 detect 分辨率或调整相机视场
- **AND** 系统 MUST 说明录制主码流不会改善运行时识别
- **AND** 系统 MUST 给出可执行的验证步骤

#### Scenario: 夜间成像风险

- **WHEN** 相机在夜间或低照度条件下运行
- **THEN** 系统 MUST 提示快门速度、红外补光、WDR、降噪和焦距等成像风险
- **AND** 系统 MUST 建议使用包含夜间样本的人脸库
- **AND** 系统 MUST 说明运动模糊会降低人脸与车牌识别置信度

#### Scenario: 只读诊断

- **WHEN** 用户查看准确率诊断
- **THEN** 系统 MUST NOT 自动修改相机配置或识别阈值
- **AND** 任何配置变更 MUST 由用户显式确认后执行

### Requirement: 运行时调优指引

系统 SHALL 提供人脸与车牌的可执行调优指引，覆盖 detect 分辨率、阈值、LPR 增强、模糊过滤、夜间相机设置和验证方法。

#### Scenario: 人脸调优

- **WHEN** 用户查看人脸准确率调优指引
- **THEN** 系统 MUST 说明提高 detect 分辨率、调整最小人脸面积和识别阈值的影响
- **AND** 系统 MUST 建议注册多个清晰且包含夜间条件的样本
- **AND** 系统 MUST 说明提高最小人脸面积与降低误报之间的取舍

#### Scenario: 车牌调优

- **WHEN** 用户查看车牌准确率调优指引
- **THEN** 系统 MUST 说明 LPR 增强等级、最小车牌面积和识别阈值的影响
- **AND** 系统 MUST 建议为车牌配置格式校验
- **AND** 系统 MUST 说明模糊匹配距离在夜间 OCR 噪声下的取舍

#### Scenario: 验证方法

- **WHEN** 用户按指引调整 detect 分辨率或夜间成像参数
- **THEN** 系统 MUST 建议使用同一段夜间片段进行前后对比
- **AND** 对比 MUST 包含目标像素尺寸、识别置信度和命中次数
- **AND** 系统 MUST 提示同时观察 CPU、GPU 和推理耗时变化
