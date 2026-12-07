# Spec Delta

## MODIFIED Requirements

### Requirement: 循环播放摄像头配置

创建本地视频摄像头时，系统 SHALL 写入绝对容器路径、包含 `-stream_loop -1 -re` 的 ffmpeg 输入参数、detect 和 record 角色，以及探测得到的检测分辨率和帧率。配置 MUST 只包含摄像头条目，MUST NOT 写入 `go2rtc.streams` 或调用运行中的 go2rtc。配置写入 MUST 使用现有摄像头配置接口并在成功后提示需要重启才能生效；名称冲突时 MUST 拒绝且不得覆盖现有摄像头。

#### Scenario: 创建本地视频摄像头

- **WHEN** 管理员确认创建有效的本地视频摄像头
- **THEN** 系统写入包含绝对视频路径和循环播放参数的 ffmpeg 输入
- **AND** 输入角色包含 detect 和 record
- **AND** 检测分辨率和帧率来自探测结果
- **AND** 界面提示需要重启 Frigate 才能生效

#### Scenario: 摄像头名称冲突

- **WHEN** 管理员使用的摄像头名称已经存在
- **THEN** 系统拒绝创建
- **AND** 不覆盖现有摄像头的任何配置

#### Scenario: 配置写入失败

- **WHEN** 配置接口返回失败
- **THEN** 系统不报告摄像头创建成功
- **AND** 向管理员显示失败原因

#### Scenario: 不写入 go2rtc 流

- **WHEN** 管理员确认创建有效的本地视频摄像头
- **THEN** 写入的配置只包含 `cameras.<name>` 条目
- **AND** 配置中 MUST NOT 出现 `go2rtc.streams`
- **AND** 系统 MUST NOT 调用运行中的 go2rtc 接口

### Requirement: 本地视频实时预览

创建本地视频摄像头时，系统 MUST NOT 写入 go2rtc 流，也 MUST NOT 调用运行中的 go2rtc 接口创建、更新或删除流。摄像头配置 SHALL 保留 `live.streams` 映射；没有同名 go2rtc 流时，Live 页面 MUST 使用 Frigate 内置 jsmpeg 播放器循环播放该文件；已有同名 go2rtc 流时，系统 MUST NOT 修改或删除它，前端 MAY 使用该流。系统 MUST NOT 因 go2rtc 不可用而把摄像头创建报告为失败，也 MUST NOT 返回实时预览未就绪的警告。

#### Scenario: 创建循环 Live 流

- **WHEN** 本地视频摄像头创建成功
- **THEN** 系统只写入摄像头配置，不写入 go2rtc 流
- **AND** 没有同名 go2rtc 流时，Live 页面使用内置 jsmpeg 循环播放该文件
- **AND** 系统不调用运行中的 go2rtc 接口

#### Scenario: 不使用任意命令源

- **WHEN** 系统创建本地视频摄像头
- **THEN** 系统不生成任何 go2rtc 流或 exec、echo、expr 源
- **AND** 不需要开启任意命令执行环境变量

#### Scenario: 即时更新失败

- **WHEN** 摄像头配置写入成功但 go2rtc 服务不可用
- **THEN** 系统仍把摄像头创建报告为成功
- **AND** 不返回实时预览未就绪的警告
- **AND** Live 页面使用内置 jsmpeg

#### Scenario: 源文件不可用

- **WHEN** 源视频被删除或移动后打开 Live 页面
- **THEN** Live 页面显示流不可用或无法播放
- **AND** 摄像头配置仍保留原路径，等待管理员修正或删除摄像头

#### Scenario: 同名 go2rtc 流已存在

- **WHEN** 部署中已存在与摄像头同名的 go2rtc 流
- **THEN** 系统不修改、不覆盖、不删除该流
- **AND** 摄像头创建成功
- **AND** 前端 MAY 使用该流进行 Live 播放

### Requirement: 添加摄像头向导集成

添加摄像头向导 SHALL 在现有 RTSP 和 ONVIF 来源之外提供“本地视频”来源。管理员选择该来源后 SHALL 看到媒体根目录第一层的可用文件、大小和修改时间；选择文件后 SHALL 自动探测并预填配置，再进入现有校验和保存步骤。没有可用文件时 MUST 显示空状态和放置文件的路径提示，现有网络摄像头流程 MUST 保持不变。本地视频保存 MUST 只调用本地视频创建接口，不得额外调用配置写入或 go2rtc 接口；成功后 MUST 只提示需要重启，MUST NOT 显示预览未就绪警告。

#### Scenario: 选择本地视频来源

- **WHEN** 管理员打开添加摄像头向导
- **THEN** 向导提供本地视频来源选项
- **AND** 选择后显示媒体根目录第一层的可用视频文件

#### Scenario: 从列表创建摄像头

- **WHEN** 管理员从列表选择一个视频并继续
- **THEN** 向导自动探测该文件
- **AND** 预填检测分辨率和帧率
- **AND** 进入现有校验和保存步骤

#### Scenario: 没有可选择的文件

- **WHEN** 媒体根目录第一层没有受支持的视频
- **THEN** 向导显示空状态
- **AND** 提示管理员把视频放到媒体根目录后重新加载

#### Scenario: 网络摄像头流程不受影响

- **WHEN** 管理员选择 RTSP、ONVIF 或其他现有来源
- **THEN** 原有探测、配置和保存行为保持不变
- **AND** 不显示本地视频专用字段

#### Scenario: 保存本地视频不写 go2rtc

- **WHEN** 管理员保存本地视频摄像头
- **THEN** 向导只调用 `POST /local_videos/cameras`
- **AND** 不额外调用 `PUT /config/set` 或 `PUT /go2rtc/streams/...`
- **AND** 成功后只显示创建成功和需要重启的提示
- **AND** 不显示实时预览未就绪警告

### Requirement: 本地视频生命周期与限制

本地视频源文件 SHALL 由用户管理。删除、禁用或修改摄像头配置 MUST NOT 删除、移动或改写源视频文件；系统也不 SHALL 上传、复制或转码该文件。向导 MUST 说明摄像头会循环播放该文件、配置保存后需要重启，并说明 Live 预览在没有同名 go2rtc 流时使用内置 jsmpeg，且不会创建 go2rtc 流。

#### Scenario: 删除摄像头不删除源文件

- **WHEN** 管理员删除或禁用一个本地视频摄像头
- **THEN** 系统只修改摄像头配置
- **AND** 源视频文件仍然存在且内容不变

#### Scenario: 创建过程不复制文件

- **WHEN** 系统创建本地视频摄像头
- **THEN** 摄像头直接引用用户选择的原文件路径
- **AND** 不创建副本、不转码、不上传该文件

#### Scenario: 显示循环和重启提示

- **WHEN** 管理员查看本地视频来源或确认创建
- **THEN** 界面说明视频会循环播放
- **AND** 说明保存配置后需要重启 Frigate
- **AND** 说明 Live 预览在没有同名 go2rtc 流时使用内置 jsmpeg
- **AND** 不声称创建了 go2rtc 流
