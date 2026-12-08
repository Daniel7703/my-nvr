# Spec Delta

## MODIFIED Requirements

### Requirement: 循环播放摄像头配置

创建本地视频摄像头时，系统 SHALL 写入绝对容器路径、包含 `-re` 且不包含 `-stream_loop -1` 的 ffmpeg 输入参数、detect 和 record 角色，以及探测得到的检测分辨率和帧率。系统 SHALL 生成由源视频和 5 秒 gap 交替组成的有限 concat 播放列表，重复次数 MUST 足以覆盖约 7 天并受上限约束。配置 MUST 只包含摄像头条目，MUST NOT 写入 `go2rtc.streams` 或调用运行中的 go2rtc。配置写入 MUST 使用现有摄像头配置接口并在成功后提示需要重启才能生效；名称冲突时 MUST 拒绝且不得覆盖现有摄像头。

#### Scenario: 创建本地视频摄像头

- **WHEN** 管理员确认创建有效的本地视频摄像头
- **THEN** 系统写入包含绝对视频路径和 `-re` 的 ffmpeg 输入
- **AND** 输入参数 MUST NOT 包含 `-stream_loop -1`
- **AND** 生成的播放列表包含多组源视频和 gap 条目
- **AND** 输入角色包含 detect 和 record
- **AND** 检测分辨率和帧率来自探测结果
- **AND** 界面提示需要重启 Frigate 才能生效

#### Scenario: 播放列表覆盖长时间运行

- **WHEN** 源视频时长已知
- **THEN** 系统按源视频时长加 5 秒 gap 计算重复次数
- **AND** 重复次数使播放列表覆盖约 7 天
- **AND** 重复次数不超过配置的上限

#### Scenario: 源视频时长未知

- **WHEN** 探测结果不包含可用时长
- **THEN** 系统使用固定安全重复次数生成播放列表
- **AND** 创建流程不因缺少时长而失败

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

## ADDED Requirements

### Requirement: 已有本地视频摄像头迁移

启动加载配置时，系统 SHALL 迁移已有本地视频摄像头：当某个 ffmpeg input 的 path 位于 `/config/.local_video_loop/<camera>/loop.ffconcat` 且 input_args 包含 `-stream_loop -1` 时，系统 MUST 从 input_args 移除 `-stream_loop -1`，并将该播放列表扩展为多组源视频和 gap 条目。迁移 MUST 幂等，MUST 保留其他摄像头、其他 input 和非本地视频输入不变，并 MUST 在成功修改后写入 `config.yml`。如果播放列表缺失、不可读或不是标准的两条目结构，系统 MUST 仍移除 `-stream_loop -1`，记录警告，并保留现有播放列表内容。

#### Scenario: 迁移已有本地视频摄像头

- **WHEN** 配置中存在使用旧 `-stream_loop -1` 参数的本地视频摄像头
- **THEN** 启动迁移移除该参数
- **AND** 将标准两条目播放列表扩展为多组源视频和 gap 条目
- **AND** 其他摄像头和自定义输入保持不变
- **AND** 迁移结果写入 `config.yml`

#### Scenario: 重复启动保持幂等

- **WHEN** 已完成迁移的配置再次启动
- **THEN** 迁移不重复扩展播放列表
- **AND** 不产生额外配置变更

#### Scenario: 播放列表不可用

- **WHEN** 本地视频摄像头的播放列表缺失、不可读或不是标准两条目结构
- **THEN** 系统仍移除 `-stream_loop -1`
- **AND** 记录警告并保留现有播放列表
- **AND** 配置迁移继续处理其他摄像头
