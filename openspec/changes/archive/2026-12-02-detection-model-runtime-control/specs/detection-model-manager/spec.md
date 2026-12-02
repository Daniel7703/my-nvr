# Spec Delta

## Purpose

在现有检测模型管理能力上增加模型运行时启停、受影响相机暂停与恢复、停止状态持久化和生命周期故障处理，不改变模型配置字段、导入流程和分配语义。

## ADDED Requirements

### Requirement: 模型运行时启停

系统 SHALL 允许管理员在模型目录对每个已配置模型执行 Start 和 Stop。Stop SHALL 结束该模型全部 detector 进程并释放其设备资源；Start SHALL 按原设备重建进程，并在模型加载完成后恢复运行。同一模型的多个 detector 进程 SHALL 作为一个整体启停。

#### Scenario: 停止运行中的模型

- **WHEN** 管理员确认停止一个 running 模型
- **THEN** 系统将该模型状态置为 stopping
- **AND** 结束该模型的全部 detector 进程
- **AND** 清空该 scene 的检测队列
- **AND** 状态最终变为 stopped

#### Scenario: 启动已停止的模型

- **WHEN** 管理员对 stopped 模型点击 Start
- **THEN** 状态变为 starting
- **AND** 系统按原设备创建 detector 进程
- **AND** 全部 detector 就绪后状态变为 running

#### Scenario: 启动失败回滚

- **WHEN** 任一 detector 在启动超时前未就绪或进程提前退出
- **THEN** 系统停止本次已经启动的进程
- **AND** 模型状态变为 error
- **AND** 使用该模型的相机保持暂停目标检测

#### Scenario: 多设备整体启停

- **WHEN** 模型配置了多个设备
- **THEN** 所有设备进程同时进入 stopping 或 starting
- **AND** 不会出现部分设备运行、部分设备停止的稳定状态

#### Scenario: 转换中的重复操作

- **WHEN** 模型处于 starting 或 stopping
- **THEN** 新的 Start 或 Stop 请求返回冲突
- **AND** 当前转换继续执行

#### Scenario: 非管理员操作

- **WHEN** 非管理员调用 Start 或 Stop API
- **THEN** 请求被拒绝
- **AND** 模型状态不变

### Requirement: 相机暂停与恢复

系统 SHALL 在停止被相机引用的模型时暂停这些相机的目标检测，并在模型成功启动后自动恢复。暂停期间 SHALL 保留运动检测、录像和相机运行；SHALL NOT 向已停止模型的检测队列提交推理请求。停止确认 SHALL 列出受影响相机，并建议先把相机分配到其他模型。

#### Scenario: 停止被相机引用的模型

- **WHEN** 管理员停止一个被多路相机使用的模型
- **THEN** 确认框列出受影响相机
- **AND** 确认后这些相机暂停目标检测
- **AND** 录像、运动检测和相机本身继续运行

#### Scenario: 启动后恢复

- **WHEN** 已停止模型成功启动并进入 running
- **THEN** 使用该模型的相机自动恢复目标检测
- **AND** 不需要重启 Frigate 或相机进程

#### Scenario: 停止默认模型

- **WHEN** 管理员停止 scene 为 default 的模型
- **THEN** 确认框说明所有未单独指定 scene 的相机都会暂停
- **AND** 允许管理员继续停止

#### Scenario: 停止无相机引用的模型

- **WHEN** 管理员停止一个没有相机使用的模型
- **THEN** 不暂停任何相机
- **AND** 该模型的 detector 进程仍被停止

### Requirement: 停止状态持久化

系统 SHALL 将管理员主动停止的模型状态持久化到 config 目录的运行时状态文件，并在 Frigate 重启后恢复停止状态和相关相机的暂停状态。持久化条目 SHALL 包含模型配置指纹；当模型路径、设备或输入参数变化导致指纹不匹配时，系统 SHALL 忽略旧条目并在启动时正常运行该模型。Start 请求 SHALL 清除对应停止条目；启动失败产生的 error SHALL NOT 持久化为停止。

#### Scenario: 重启后保持停止

- **WHEN** 管理员停止模型后重启 Frigate
- **THEN** 该模型不会自动启动
- **AND** 模型状态显示为 stopped
- **AND** 使用该模型的相机从启动开始暂停目标检测

#### Scenario: 启动后清除持久化

- **WHEN** 管理员启动一个已持久化停止的模型
- **THEN** 系统清除该 scene 的停止条目
- **AND** 后续重启按正常配置启动该模型

#### Scenario: 配置变化使旧状态失效

- **WHEN** 停止模型的 path、devices 或输入参数被修改后重启 Frigate
- **THEN** 旧停止条目的指纹不匹配
- **AND** 系统忽略该条目并启动新配置

#### Scenario: 状态文件损坏

- **WHEN** 状态文件缺失或 JSON 损坏
- **THEN** 系统按未停止处理
- **AND** 记录错误但不阻止 Frigate 启动

### Requirement: 生命周期状态与故障处理

系统 SHALL 在 stats 中暴露每个 detector 的运行时状态，并让 watchdog 只检查 running 模型。starting、stopping、stopped、error 状态 SHALL 跳过 watchdog 的自动重启；running 模型的意外退出 SHALL 保持现有 watchdog 行为。停止后 SHALL 清除旧 PID、推理速度和 detection_start。

#### Scenario: watchdog 跳过主动停止

- **WHEN** 模型处于 stopped 状态
- **THEN** watchdog 不会因为该模型进程不存在而重启 Frigate

#### Scenario: 启动失败不触发重启循环

- **WHEN** 运行时 Start 失败并进入 error
- **THEN** 相机保持暂停
- **AND** watchdog 不会反复重启 Frigate
- **AND** 管理员可以再次点击 Start

#### Scenario: stats 反映停止状态

- **WHEN** 模型被停止
- **THEN** stats 中该 detector 的 state 为 stopped
- **AND** pid 为空
- **AND** inference_speed 为 0

#### Scenario: 运行中意外退出

- **WHEN** running 模型的 detector 进程意外退出
- **THEN** watchdog 保持现有的 Frigate 重启行为
- **AND** 不会把意外退出误判为管理员主动停止

## MODIFIED Requirements

### Requirement: 模型目录与状态

系统 SHALL 在 Manage 视图列出每个已配置模型的 scene、模型文件、硬件设备、使用该模型的相机、加载状态、最近推理速度和运行时状态。运行时状态 SHALL 为 running、starting、stopping、stopped、error 之一；状态不可用时 SHALL 显示明确的未知状态，而不是错误值。已停止模型 SHALL 不再显示旧的推理速度或 PID。

#### Scenario: 查看多个模型

- **WHEN** 配置中存在多个模型 scene
- **THEN** 每个 scene 显示为独立条目
- **AND** 条目列出对应文件、设备和引用它的相机

#### Scenario: 状态不可用

- **WHEN** 检测器尚未上报推理速度或加载状态
- **THEN** 对应字段显示未知状态
- **AND** 页面其余内容仍然可用

#### Scenario: 查看已停止模型

- **WHEN** 管理员停止某个模型
- **THEN** 该模型行显示 stopped
- **AND** 推理速度显示为不可用
- **AND** 不再显示停止前的 PID 或旧速度
