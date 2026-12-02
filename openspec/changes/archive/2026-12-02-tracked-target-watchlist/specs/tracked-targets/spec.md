# tracked-targets Specification

## Purpose

规定核查回放中的目标框选、追踪目标的创建与管理、实时命中判定、即时通知以及核查片段升级的完整行为。

## ADDED Requirements

### Requirement: 核查回放中的目标框选

系统 SHALL 允许用户在单画面核查回放的暂停帧上框选目标区域，并基于该区域发起识别。

#### Scenario: 暂停后选择目标

- **WHEN** 用户在单画面核查回放中暂停视频并触发「选择目标」
- **THEN** 播放器 MUST 进入框选模式
- **AND** 用户拖拽 MUST 得到一个可见的矩形选区
- **AND** 释放鼠标后 MUST 显示识别类型选择

#### Scenario: 视频未暂停

- **WHEN** 视频正在播放且用户触发「选择目标」
- **THEN** 系统 MUST 先暂停视频再进入框选模式
- **AND** 框选区域 MUST 对应当前暂停帧

#### Scenario: 取消框选

- **WHEN** 用户在框选模式中取消操作
- **THEN** 系统 MUST 退出框选模式
- **AND** MUST NOT 创建目标或发送识别请求

#### Scenario: 多画面网格

- **WHEN** 用户处于核查多画面网格
- **THEN** 第一阶段 MUST NOT 提供「选择目标」入口

### Requirement: 人脸目标复用现有人员库

人脸追踪目标 SHALL 只引用现有人脸库中的名称，不得单独保存人脸特征。

#### Scenario: 框选已知人脸

- **WHEN** 用户框选人脸并选择人脸识别
- **THEN** 系统 MUST 调用现有人脸识别接口
- **AND** 识别成功时 MUST 预填匹配到的人脸名称和置信度
- **AND** 用户确认后 MUST 创建引用该名称的追踪目标

#### Scenario: 框选未知人脸

- **WHEN** 识别结果为空或用户选择注册新的人脸
- **THEN** 系统 MUST 要求输入新名称
- **AND** 系统 MUST 通过现有注册接口把人脸样本加入人脸库
- **AND** 注册成功后 MUST 创建引用该名称的追踪目标

#### Scenario: 注册失败

- **WHEN** 人脸注册接口返回错误
- **THEN** 系统 MUST 显示失败原因
- **AND** MUST NOT 创建追踪目标

#### Scenario: 人脸识别未启用

- **WHEN** 目标相机未启用人脸识别
- **THEN** 系统 MUST 提示该相机无法进行人脸识别
- **AND** MUST NOT 创建人脸追踪目标

### Requirement: 车牌目标使用独立匹配规则

车牌追踪目标 SHALL 在目标自身保存车牌文本、匹配模式和匹配距离，不得写入摄像头的 `known_plates`。

#### Scenario: 框选车牌并识别

- **WHEN** 用户框选车牌并选择车牌识别
- **THEN** 系统 MUST 对裁剪图执行 OCR
- **AND** 识别成功时 MUST 预填车牌文本和置信度
- **AND** 识别失败时 MUST 允许用户手动填写车牌文本

#### Scenario: 精确匹配

- **WHEN** 车牌目标使用精确匹配模式
- **THEN** 只有 OCR 文本与目标车牌完全一致时 MUST 判定为命中

#### Scenario: 模糊匹配

- **WHEN** 车牌目标启用模糊匹配
- **THEN** 系统 MUST 使用目标配置的距离阈值比较 OCR 文本与目标车牌
- **AND** 未配置逐目标阈值时 MUST 使用车牌识别的默认匹配距离

#### Scenario: 不修改摄像头配置

- **WHEN** 用户创建、修改或删除车牌追踪目标
- **THEN** 系统 MUST NOT 写入任何摄像头的 `known_plates`
- **AND** 现有车牌识别结果 MUST 保持不变

### Requirement: 追踪目标的独立管理

系统 SHALL 提供独立的追踪目标管理入口，支持目标的创建、编辑、启停、删除和命中记录查看。

#### Scenario: 目标列表

- **WHEN** 管理员打开追踪目标管理页
- **THEN** 页面 MUST 列出每个目标的名称、类型、启停状态、适用相机和最近命中时间

#### Scenario: 编辑目标

- **WHEN** 管理员修改目标名称、适用相机、冷却时间或通知开关
- **THEN** 系统 MUST 保存修改
- **AND** 后续命中 MUST 使用新的配置

#### Scenario: 停用目标

- **WHEN** 目标处于停用状态
- **THEN** 系统 MUST NOT 产生该目标的命中记录或通知

#### Scenario: 删除目标

- **WHEN** 管理员删除追踪目标
- **THEN** 后续识别 MUST NOT 再产生该目标的命中
- **AND** 已有命中记录 MUST 按保留策略保留或删除

#### Scenario: 查看命中记录

- **WHEN** 管理员查看某个目标
- **THEN** 系统 MUST 显示命中时间、相机、识别值和关联事件
- **AND** 命中记录 MUST 按时间倒序排列

#### Scenario: 权限

- **WHEN** 非管理员用户访问追踪目标管理
- **THEN** 系统 MUST NOT 允许创建、修改或删除目标
- **AND** 命中记录 MUST 只包含该用户有权访问的相机

### Requirement: 实时命中、通知与核查升级

系统 SHALL 在追踪目标匹配到时写入命中记录、立即发送通知，并把对应核查片段提升为告警。

#### Scenario: 人脸命中

- **WHEN** 实时人脸识别产生的 `sub_label` 与启用的目标名称一致
- **AND** 该目标适用于当前相机
- **THEN** 系统 MUST 记录一次命中
- **AND** MUST 立即发送通知

#### Scenario: 车牌命中

- **WHEN** 实时车牌 OCR 文本按目标规则匹配成功
- **AND** 该目标适用于当前相机
- **THEN** 系统 MUST 记录一次命中
- **AND** MUST 立即发送通知

#### Scenario: 同一对象去重

- **WHEN** 同一个 `object_id` 已经命中过某个目标
- **THEN** 在其生命周期内 MUST NOT 再次产生该目标的命中或通知

#### Scenario: 目标冷却

- **WHEN** 某个目标在同一相机上于冷却时间内再次匹配到不同对象
- **THEN** 系统 MUST NOT 重复发送通知
- **AND** 冷却时间 MUST 默认为 60 秒并允许逐目标覆盖

#### Scenario: 跨相机命中

- **WHEN** 同一目标在不同相机上分别匹配成功
- **THEN** 系统 MUST 产生独立的命中记录和通知

#### Scenario: 核查片段升级

- **WHEN** 目标命中关联到某个核查片段
- **THEN** 系统 MUST 把该片段的严重级别提升为告警
- **AND** MUST 把目标信息写入片段数据
- **AND** MUST 通过现有核查更新通道广播变更

#### Scenario: 通知权限

- **WHEN** 系统准备发送目标命中通知
- **THEN** 只有拥有对应相机访问权限且已注册通知的用户 MUST 收到通知

#### Scenario: 通知不可用

- **WHEN** 全局通知未配置或没有可用的推送订阅
- **THEN** 系统 MUST 仍然记录命中和提升核查片段
- **AND** MUST NOT 因通知失败而丢弃命中
