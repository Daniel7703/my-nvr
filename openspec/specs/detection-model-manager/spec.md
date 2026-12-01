# detection-model-manager Specification

## Purpose

提供独立的检测模型管理能力，让管理员导入、校验、查看和删除检测模型，为全局默认与每路相机分配模型，同时保留现有配置表单和回滚路径。

## Requirements

### Requirement: 独立模型管理页

系统 SHALL 在 Settings > System > Detection models 提供独立管理页，包含 Manage 和 Advanced 两个视图；Manage 提供模型目录、导入和相机分配，Advanced 保留现有 `models` 配置表单。

#### Scenario: 打开模型管理页

- **WHEN** 已认证用户进入 Settings > System > Detection models
- **THEN** 页面显示 Manage 和 Advanced 两个视图
- **AND** Manage 视图显示当前模型目录和相机分配入口

#### Scenario: 使用高级配置

- **WHEN** 用户切换到 Advanced 视图
- **THEN** 页面显示现有 `models` 配置表单
- **AND** 现有字段、校验、保存和重启提示保持可用

### Requirement: 模型目录与状态

系统 SHALL 在 Manage 视图列出每个已配置模型的 scene、模型文件、硬件设备、使用该模型的相机、加载状态和最近推理速度；状态不可用时 SHALL 显示明确的未知状态，而不是错误值。

#### Scenario: 查看多个模型

- **WHEN** 配置中存在多个模型 scene
- **THEN** 每个 scene 显示为独立条目
- **AND** 条目列出对应文件、设备和引用它的相机

#### Scenario: 状态不可用

- **WHEN** 检测器尚未上报推理速度或加载状态
- **THEN** 对应字段显示未知状态
- **AND** 页面其余内容仍然可用

### Requirement: 模型导入

系统 SHALL 允许管理员通过文件上传或 HTTPS URL 导入 ONNX 模型、OpenVINO IR（`.xml` 与同名 `.bin`）以及配套 labelmap，并将文件保存到 `model_cache`，不得写入版本控制目录。

#### Scenario: 上传 ONNX 模型

- **WHEN** 管理员上传 `.onnx` 文件和匹配的 labelmap
- **THEN** 系统保存文件并返回可用的模型标识
- **AND** 导入结果包含输入尺寸、布局、像素格式、数据类型和输出形状

#### Scenario: 从 URL 导入

- **WHEN** 管理员提交一个 HTTPS 模型 URL
- **THEN** 系统下载文件到临时位置并在校验通过后原子保存
- **AND** 导入结果记录来源 URL 和文件摘要

#### Scenario: OpenVINO 文件不完整

- **WHEN** 管理员只上传 OpenVINO `.xml` 而缺少同名 `.bin`
- **THEN** 系统拒绝导入
- **AND** 返回缺失文件的明确错误

### Requirement: 模型校验与兼容性

系统 SHALL 在导入和保存前校验模型输入输出、labelmap 类别数和 Frigate 后处理兼容性；SHALL 拒绝路径穿越、错误扩展名、超大文件、非 4D 或动态空间维度输入、缺少输出的模型，以及端到端 `(1, 300, 6)` 输出头。

#### Scenario: 校验 YOLO26n 默认导出

- **WHEN** 管理员导入使用默认 one-to-many 头的 YOLO26n 模型并提供 COCO-80 labelmap
- **THEN** 系统识别输入为 `1x3x640x640`、输出为 `1x84x8400`
- **AND** 校验通过并套用 `yolo-generic`、NCHW、RGB、float 预设

#### Scenario: 拒绝端到端输出头

- **WHEN** 模型输出形状为 `(1, 300, 6)`
- **THEN** 系统拒绝该模型
- **AND** 错误信息说明当前后处理不支持端到端输出头

#### Scenario: labelmap 类别数不匹配

- **WHEN** labelmap 的类别数与模型输出类别数不一致
- **THEN** 系统拒绝导入或保存
- **AND** 返回期望类别数与实际类别数

#### Scenario: 非法路径或扩展名

- **WHEN** 导入请求包含路径穿越、非白名单扩展名或超过大小限制的文件
- **THEN** 系统拒绝请求
- **AND** 不写入 `model_cache` 之外的任何路径

### Requirement: 模型分配与重启

系统 SHALL 支持将任一已校验模型设为全局 `default`，并允许每路相机通过 `detect.scene` 选择模型；未设置 scene 的相机 SHALL 使用全局 `default`。保存分配后 SHALL 明确提示需要重启检测进程。

#### Scenario: 设置全局默认

- **WHEN** 管理员把一个模型设为全局 default
- **THEN** 配置中的 `default` scene 指向该模型
- **AND** 未单独指定 scene 的相机使用该模型

#### Scenario: 为单路相机分配

- **WHEN** 管理员为某路相机选择另一个模型 scene
- **THEN** 该相机的 `detect.scene` 更新为所选 scene
- **AND** 其他相机的分配不受影响

#### Scenario: 批量应用与重启提示

- **WHEN** 管理员把同一模型批量应用到多路相机并保存
- **THEN** 所有选中相机的 `detect.scene` 更新
- **AND** 保存结果提示必须重启检测进程才能生效

### Requirement: 模型删除与回滚

系统 SHALL 允许管理员删除由模型管理页导入的模型及其文件；SHALL 拒绝删除 Frigate+ 模型、系统自带模型或 `model_cache` 之外的路径。删除被相机引用的模型时 SHALL 要求先重新分配或确认回退到 `default`。

#### Scenario: 删除导入模型

- **WHEN** 管理员删除一个未被相机引用的导入模型
- **THEN** 系统删除对应导入目录和元数据
- **AND** 模型不再出现在目录中

#### Scenario: 删除被引用的模型

- **WHEN** 管理员删除仍被某路相机使用的模型
- **THEN** 系统阻止删除或要求先重新分配
- **AND** 不会留下指向不存在模型的 scene

#### Scenario: 回滚到 MobileDet

- **WHEN** 管理员把相机 scene 改回 `default` 或删除 YOLO26n 分配
- **THEN** 相机继续使用原有 MobileDet 默认模型
- **AND** 不需要修改手写 YAML 或重新导入权重

### Requirement: 安全、许可与兼容性

模型导入、校验和删除 API SHALL 仅允许管理员调用；系统 SHALL 对 URL 导入拒绝 loopback、私网、链路本地地址和跳转到这些地址的重定向，并 SHALL 在导入界面显示 YOLO26 的 AGPL-3.0 许可提示。现有 `models` 字段、Frigate+、profiles/overrides 和手写 YAML SHALL 保持兼容。

#### Scenario: 非管理员调用

- **WHEN** 非管理员用户请求模型导入、校验或删除
- **THEN** API 返回 403
- **AND** 不创建、修改或删除任何模型文件

#### Scenario: 拒绝内网 URL

- **WHEN** 管理员提交指向 localhost、私网或链路本地地址的模型 URL
- **THEN** 系统拒绝下载
- **AND** 返回 URL 不允许的错误

#### Scenario: 保留现有配置能力

- **WHEN** 用户继续使用现有 `models` 表单、Frigate+ 模型、profiles/overrides 或手写 YAML
- **THEN** 原有配置和保存流程继续工作
- **AND** 模型管理页不会覆盖或删除这些模型
