# phone-camera Specification

## Purpose

定义手机摄像头通过 C+ 架构接入 Frigate 的完整行为，包括配对、受限发布、浏览器前台采集约束、go2rtc restream、状态管理和撤销。

## Requirements

### Requirement: 手机摄像头配对

系统 SHALL 允许管理员在 Frigate Web UI 创建手机摄像头，生成对应的 go2rtc stream、restream 输入和受限发布凭据，并向用户展示配对二维码或链接。配对页面 SHALL 允许未登录的手机浏览器使用一次性配对码换取发布凭据，但 MUST 限流，并拒绝无效、过期或重复使用的配对码。

#### Scenario: 创建配对

- **WHEN** 管理员选择 Phone Camera，输入唯一的摄像头名称并确认
- **THEN** 系统创建 camera 配置、空 go2rtc stream 和 scoped 发布凭据
- **AND** 页面展示可用的配对二维码或链接

#### Scenario: 名称冲突

- **WHEN** 管理员输入已存在的摄像头名称
- **THEN** 系统拒绝创建并显示明确的名称冲突错误
- **AND** 不留下部分写入的 camera 或 go2rtc 配置

#### Scenario: 非管理员创建

- **WHEN** 非管理员用户尝试创建手机摄像头
- **THEN** 系统返回 403，且不签发任何发布凭据

#### Scenario: 未登录配对

- **WHEN** 手机浏览器使用有效的一次性配对码调用配对接口
- **THEN** 系统返回该手机摄像头的发布凭据
- **AND** 配对码立即失效
- **AND** 手机不需要登录 Frigate UI

#### Scenario: 配对码滥用

- **WHEN** 请求使用无效、过期或已使用的配对码，或超过配对限流
- **THEN** 系统拒绝请求并返回明确错误
- **AND** 不签发发布凭据

### Requirement: 受限发布凭据

系统 SHALL 签发只能向指定手机摄像头 stream 发布媒体的短期凭据，凭据 MUST 支持过期和撤销，且 MUST NOT 授予管理权限。凭据 SHALL 通过 `X-Phone-Camera-Token` 请求头传递。

#### Scenario: 向指定 stream 发布

- **WHEN** 手机使用配对凭据向绑定的 stream 发起 WHIP 发布
- **THEN** 系统接受发布并建立媒体会话

#### Scenario: 向其他 stream 发布

- **WHEN** 手机使用某个摄像头的凭据向另一个 stream 发起发布
- **THEN** 系统拒绝请求，且不建立媒体会话

#### Scenario: 凭据过期或撤销

- **WHEN** 手机使用已过期或已撤销的凭据发起发布
- **THEN** 系统返回未授权错误
- **AND** 不向 go2rtc 写入任何媒体

#### Scenario: 凭据访问管理接口

- **WHEN** 手机使用配对凭据访问管理员 API
- **THEN** 系统拒绝请求，凭据不能提升为管理员权限

### Requirement: 前台采集与屏幕常亮

浏览器发布页 SHALL 仅在页面处于前台且用户可见时采集并发布摄像头画面，并 SHALL 在配对和推流界面明确提示不得锁屏或切后台。发布页 SHALL 在支持时请求屏幕 Wake Lock；不支持或请求失败时 SHALL 显示明确提示。

#### Scenario: 前台推流

- **WHEN** 浏览器发布页处于前台，用户确认开始推流
- **THEN** 页面采集摄像头并通过已配对通道发布
- **AND** 界面持续显示正在推流的可见状态

#### Scenario: 切后台或锁屏

- **WHEN** 页面进入后台、失去焦点、页面隐藏或屏幕被锁定
- **THEN** 页面停止采集和发布，并释放摄像头
- **AND** 不在用户不可见时继续采集

#### Scenario: 保持屏幕常亮

- **WHEN** 推流正在进行
- **THEN** 页面请求屏幕 Wake Lock，并允许用户随时停止推流
- **AND** 浏览器不支持或请求失败时，页面提示用户手动保持屏幕常亮

#### Scenario: 回到前台

- **WHEN** 页面从后台回到前台
- **THEN** 页面显示连接已中断，并要求用户确认后重新开始推流
- **AND** 不复用已被系统回收的采集会话

### Requirement: WHIP 发布与 go2rtc 接入

浏览器发布页 SHALL 通过 WHIP 将媒体发布到已配对的 go2rtc stream，go2rtc SHALL 将该 stream 以 RTSP 提供给 Frigate，供 detect 和 record 角色使用。

#### Scenario: 成功发布

- **WHEN** 发布页向 `/api/go2rtc/webrtc?dst=<stream>` 提交 SDP offer
- **THEN** go2rtc 返回 SDP answer 并建立发布会话
- **AND** Frigate 可以通过对应的 RTSP restream 进行检测和录像

#### Scenario: 目标 stream 不存在

- **WHEN** 发布页向未配置的 stream 发布
- **THEN** 系统拒绝发布并返回明确错误
- **AND** 不创建临时 stream

#### Scenario: 不支持的编码

- **WHEN** 发布页提供的媒体编码无法被 go2rtc 或 Frigate 消费
- **THEN** 系统拒绝会话并返回编码不支持错误
- **AND** 不留下半建立的流

#### Scenario: 网络中断后重连

- **WHEN** 推流期间网络中断后恢复
- **THEN** 页面显示连接状态并重新建立发布会话
- **AND** 旧会话被清理，不产生重复的媒体源

### Requirement: 手机摄像头状态与生命周期

系统 SHALL 展示每个手机摄像头的在线或离线状态和最后推流时间，并 SHALL 在删除或撤销时停止接收该 stream 并清理相关配置。

#### Scenario: 在线状态

- **WHEN** go2rtc 正在接收该手机摄像头的媒体
- **THEN** 管理界面显示在线状态
- **AND** 推流停止后状态变为离线

#### Scenario: 最后推流时间

- **WHEN** 管理员查看手机摄像头详情
- **THEN** 系统显示最后推流时间或从未推流的明确状态

#### Scenario: 删除手机摄像头

- **WHEN** 管理员删除手机摄像头
- **THEN** 系统撤销发布凭据、停止接收该 stream，并移除 camera 与 go2rtc 配置
- **AND** 不留下孤立的 stream 或 token

#### Scenario: 重新配对

- **WHEN** 管理员为已有手机摄像头生成新的配对凭据
- **THEN** 旧凭据立即失效，并展示新的二维码或链接

### Requirement: 多手机摄像头隔离

系统 SHALL 支持多个手机摄像头，并 MUST 保证每个摄像头的 stream、凭据和状态相互隔离。

#### Scenario: 两个手机同时推流

- **WHEN** 两个已配对的手机同时发布
- **THEN** 每个手机只向自己的 stream 发布
- **AND** Frigate 可以看到两路独立的摄像头

#### Scenario: 一个手机离线

- **WHEN** 其中一个手机停止推流
- **THEN** 另一个手机的推流、检测和录像不受影响

### Requirement: 编码与音频

系统 SHALL 以 H.264 视频作为手机发布的最低兼容编码，音频为可选；未启用音频时，检测和录像仍 SHALL 正常工作。浏览器发布页 MUST 优先协商 H.264，且 MUST NOT 在只能协商 VP8/VP9 时建立发布会话。

#### Scenario: 仅视频推流

- **WHEN** 发布页只发布 H.264 视频而不发布音频
- **THEN** Frigate 的检测和录像正常工作

#### Scenario: 音频不受支持

- **WHEN** 发布页提供当前链路不支持的音频编码
- **THEN** 视频继续推流，音频被省略，并向用户显示警告

#### Scenario: 分辨率与帧率

- **WHEN** 用户在发布页选择 720p 和 10 fps
- **THEN** 发布流的分辨率和帧率与选择一致，或在无法满足时给出明确提示

#### Scenario: 浏览器不支持 H.264

- **WHEN** 浏览器只能协商 VP8 或 VP9
- **THEN** 页面拒绝开始发布，并提示使用支持 H.264 的浏览器或改用手机 RTSP 方案
- **AND** 不建立发布会话

### Requirement: 配对界面与限制提示

Frigate Web UI SHALL 提供 Phone Camera 创建入口，并 SHALL 在管理员配对页和手机浏览器发布页展示前台亮屏限制、网络要求和安全提示。

#### Scenario: 创建入口

- **WHEN** 管理员打开 Add Camera
- **THEN** 可以选择 Phone Camera 来源

#### Scenario: 手机浏览器配对

- **WHEN** 手机扫描或打开配对链接
- **THEN** 浏览器打开 Frigate 托管的发布页，并要求输入或确认一次性配对码
- **AND** 不要求登录 Frigate UI

#### Scenario: 前台限制提示

- **WHEN** 用户进入手机摄像头配对页或发布页
- **THEN** 页面明确提示手机必须保持浏览器页面前台和屏幕常亮
- **AND** 明确说明不支持锁屏、切后台或 7x24 无人值守

#### Scenario: 推流测试

- **WHEN** 用户在发布页开始推流
- **THEN** 页面显示连接状态、编码和可操作的错误原因
- **AND** 管理员详情页显示在线状态和最后推流时间

### Requirement: TLS 与网络可达性

系统 SHALL 要求手机通过 HTTPS 访问配对和发布接口，并 SHALL 在 WebRTC 媒体端口不可达时向用户显示明确的网络错误。生产部署 SHOULD 使用受信任证书；自签名证书仅用于测试，且 MUST NOT 静默降级为 HTTP。

#### Scenario: 非 HTTPS 访问

- **WHEN** 手机使用 HTTP 访问配对或发布接口
- **THEN** 系统拒绝或重定向到 HTTPS
- **AND** 不建立发布会话

#### Scenario: 媒体端口不可达

- **WHEN** WebRTC 的 8555 TCP/UDP 端口不可达
- **THEN** 页面显示连接失败，并提示检查端口、防火墙或 NAT 配置

#### Scenario: 自签名证书

- **WHEN** 手机不信任 Frigate 的 TLS 证书
- **THEN** 界面提示证书信任要求，且不静默降级为不安全的连接
