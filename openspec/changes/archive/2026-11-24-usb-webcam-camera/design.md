# Design

## Context

宿主机有两颗摄像头：`/dev/video0`（HP HD Camera，MJPEG 1280x720@30 / YUYV 640x360）与 `/dev/video2`（同型号红外）；`video1`、`video3` 是 metadata 节点，不可采集。设备权限为 `root:video 660`，但 ACL 授予当前用户读写，因此无需提权。

体验环境是 unshare 用户命名空间 + chroot，`/dev` 是新建的 tmpfs，目前只挂载了若干字符设备。Frigate 的录像角色要求输入为 h264（分片直存），而 V4L2 输出 MJPEG，因此必须先转码。go2rtc 已在沙箱内运行并监听 8554，具备 `ffmpeg:` 源能力。

## Goals / Non-Goals

**Goals:**

- 摄像头画面进入 Frigate，检测与录像均正常
- 可在彩色与红外之间切换
- 与现有基于文件的演示摄像头并存

**Non-Goals:**

- 不改动 Frigate 的采集代码，不新增产品侧配置项
- 不追求音视频同步（设备无音频采集需求）
- 不做多摄像头并发采集（同一物理设备只能被一个进程打开）

## Decisions

### D1：由 go2rtc 转码为 h264，而不是让 Frigate 直读 V4L2

Frigate 直读 `/dev/video0` 在 detect 角色下可行，但录像角色会因编码不是 h264 而失败。go2rtc 转码还能同时服务实时预览（MSE/WebRTC）与 Frigate 消费，只编码一次。

替代方案：在 Frigate 的 ffmpeg 输入参数里转码。会产生多份编码、且在 detect/record 之间难以复用同一编码流。

### D2：只 bind 需要的设备节点

在 `/dev` 的 tmpfs 上按文件 bind `/dev/video0`（以及可选的 metadata 节点），而不是整块 bind 宿主 `/dev`。最小暴露面，且与现有字符设备的挂载方式一致。

### D3：显式声明输入格式与分辨率

go2rtc 源写成 `exec:` 形式，显式给出完整 ffmpeg 参数：

```
exec:ffmpeg -f v4l2 -input_format mjpeg -video_size 1280x720 -framerate 15 \
  -i /dev/video0 -c:v libx264 -preset veryfast -tune zerolatency -g 30 \
  -pix_fmt yuv420p -an -f rtsp {output}
```

显式声明避免 HP 相机在 YUYV/MJPEG 之间反复协商带来的延迟与带宽差异。实测读取时出现 `unable to decode APP fields` 警告，虽然无害，但显式参数能减少不确定性。

初始设计用的是 `ffmpeg:/dev/video0#input_format=mjpeg#width=1280#height=720#fps=15#video=h264`。实测发现 go2rtc 的 `ffmpeg:` 源只把 `#video=h264` 这类输出参数交给转码，输入侧的 `input_format` / `width` / `height` / `fps` 并不会变成 `-f v4l2 -input_format mjpeg ...` 参数，实际执行的是不带输入参数的 `ffmpeg -i /dev/video0`，靠 ffmpeg 自动协商，最终编码帧率是 30 而不是配置的 15，且 `-vf scale=1280:720` 会掩盖真实采集分辨率。因此改为 `exec:` 完全显式声明，实测 ffprobe 返回 `h264 1280x720 15fps`，与配置一致。

替代方案：依赖自动协商。同样因为上述静默忽略问题被否决。

### D4：源选择通过配置文件而非代码分支

彩色与红外是两个不同的设备节点，选择体现为 go2rtc 配置里 `webcam` 流指向哪个设备，Frigate 侧摄像头定义不变（固定消费 `rtsp://127.0.0.1:8554/webcam`）。这样切换只需改一处并重启 go2rtc。

### D5：保留演示摄像头

新摄像头以独立名字加入 `cameras`，不替换 `demo`。两路并存便于对比真实输入与文件输入的差异，也保证摄像头被其他程序占用时仍有可用画面。

## Risks / Trade-offs

- [设备被其他程序独占] → go2rtc 启动该流时失败；日志需明确指向设备占用，Frigate 侧显示该摄像头不可用，不影响其他摄像头
- [沙箱内找不到 ffmpeg] → PATH 已包含 `/usr/bin`，但需在实施时验证 go2rtc 子进程继承的 PATH；失败时的报错是"unable to start ffmpeg"，需在任务中显式检查
- [软件编码占用 CPU] → 单路 720p15 约 1 核，机器 20 核；通过降低帧率可进一步压缩
- [红外画面颜色信息缺失] → 检测模型在灰度图上仍可用，但置信度可能变化；属预期差异
- [摄像头权限在 tmpfs 重建后丢失] → `up.sh` 每次启动重建 `/dev`，设备 bind 必须写进脚本的挂载流程，不能手工挂载

## Open Questions

- 红外源的推荐 detect 分辨率是否需要与彩色源不同（待实测检测置信度后确认）
