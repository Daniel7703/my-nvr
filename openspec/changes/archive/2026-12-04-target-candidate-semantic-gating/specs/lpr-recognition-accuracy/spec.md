# Spec Delta

## ADDED Requirements

### Requirement: 手动车牌裁剪校验

系统 SHALL 在手动车牌裁剪识别中复用运行时的车牌格式、最小长度和最小面积校验，并返回可诊断的拒绝原因。

#### Scenario: 合法手动车牌

- **WHEN** 手动裁剪中的车牌归一化后通过格式和最小长度校验，且面积不低于 `lpr.min_area`
- **THEN** 系统 MUST 返回该车牌文本和置信度
- **AND** 系统 MUST 保留原始 OCR 文本用于诊断

#### Scenario: 格式或长度拒绝

- **WHEN** 手动裁剪中的文本未通过相机或全局格式校验，或长度低于 `min_plate_length`
- **THEN** 系统 MUST 拒绝该结果
- **AND** 拒绝原因 MUST 为 `format` 或 `length`，与运行时诊断原因一致
- **AND** 系统 MUST 记录具体失败字段

#### Scenario: 最小面积拒绝

- **WHEN** 手动裁剪中通过文本校验的车牌面积低于 `lpr.min_area`
- **THEN** 系统 MUST 拒绝该结果
- **AND** 拒绝原因 MUST 为 `too_small`
- **AND** 系统 MUST NOT 因为 OCR 置信度高而接受

#### Scenario: 多个车牌候选

- **WHEN** 手动裁剪中检测到多个车牌，其中部分候选未通过校验
- **THEN** 系统 MUST 只从通过校验的候选中选择结果
- **AND** 所有候选都未通过时 MUST 返回未识别

#### Scenario: 无车牌

- **WHEN** 手动裁剪中没有检测到车牌，或所有候选都未达到 OCR 识别阈值
- **THEN** 系统 MUST 返回未识别
- **AND** 拒绝原因 MUST 为 `no_detection`

#### Scenario: 源图尺寸换算

- **WHEN** 请求提供源图宽度和高度
- **THEN** 系统 MUST 把裁剪图中的车牌面积按源图与相机 detect 分辨率的比例换算后再比较 `lpr.min_area`
- **AND** 比例计算 MUST 同时考虑水平与垂直缩放

#### Scenario: 缺少源图尺寸

- **WHEN** 请求没有提供源图宽度和高度
- **THEN** 系统 MUST 使用裁剪图像素面积作为近似参考并执行面积下限校验
- **AND** 系统 MUST 记录面积判定为近似值
- **AND** MUST NOT 因为缺少源图尺寸而跳过格式和长度校验

#### Scenario: 手动结果标记

- **WHEN** 识别结果来自自由手动画框而不是人物或车辆候选
- **THEN** 系统 MUST 把结果标记为未验证宿主
- **AND** 界面 MUST NOT 把该结果展示为已验证车辆归属
- **AND** 用户确认后仍 MUST 允许创建车牌追踪目标
