# Proposal

## Why

当前 demo 摄像头消费的是循环播放的 mp4 文件，只能证明流水线能跑通，无法体验真实的采集延迟、运动检测抖动、摄像头断流与重连。机器上有一台 HP HD Camera（`/dev/video0`，MJPEG 1280x720）以及一颗 IR 摄像头（`/dev/video2`），但 Frigate 的 `record` 角色要求输入为 h264，V4L2 的 MJPEG 不能直接喂给它。

## What Changes

- 把宿主 USB 摄像头设备节点 bind 进体验环境的 chroot（当前 `/dev` 只挂了 null/zero/full/random/urandom/tty）
- 在 go2rtc 中新增一路由 `ffmpeg:/dev/video0#video=h264` 转码的 RTSP 流，对外暴露在已有的 8554 端口
- 在 `config/config.yml` 增加一个消费该 RTSP 的摄像头（detect + record），与现有 mp4 demo 摄像头并存，便于对比
- 提供切换方式：选择 `video0`（彩色）或 `video2`（红外）作为源
- 记录设备独占约束（go2rtc 占用期间其他程序无法打开该摄像头）与停止方式

## Capabilities

### New Capabilities

- `dev-harness/webcam-input`: 本地体验环境通过 go2rtc 把 USB 摄像头（V4L2/MJPEG）转成 h264 RTSP 并提供给 Frigate 的能力，包括设备绑定、编码参数与源选择

### Modified Capabilities

（无。）

## Impact

- `.devrun/up.sh`：`/dev/video*` 设备节点 bind（必要时含 `video1` metadata 节点）
- `.devrun/go2rtc.yaml`：新增 `webcam` 流，明确 `#input_format=mjpeg`、分辨率、帧率与 h264 编码
- `config/config.yml`：新增摄像头定义，detect 分辨率与 fps 需与流一致
- 资源：单路 720p h264 软件编码约占 1 个核，机器为 20 核，可接受
- 风险：`ffmpeg` 源在 chroot 内的可执行性、HP 相机 MJPEG 的格式协商需要实测确认；设备被其他程序占用时启动失败需给出明确日志
