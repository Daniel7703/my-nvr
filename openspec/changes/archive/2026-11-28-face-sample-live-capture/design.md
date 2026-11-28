## Context

新建人脸向导的摄像头来源（`FaceCreateWizardDialog`）在进入图片步骤时会调用 `fetchCameraSnapshot` 请求一次 `latest.jpg`，并直接把结果作为预览。用户无法看到连续画面，也无法确认点击按钮时冻结的是哪一帧；按钮文案虽然已有「抓拍 / 重新抓拍」，但行为与文案并不对应。

Frigate 已有成熟的 Live 播放链路：`LivePlayer` 根据 `useCameraLiveMode` 解析出的模式（WebRTC / MSE / JSMpeg）播放实时流，并在不支持时回退到静态图。人脸抓拍应复用这条链路，而不是另建串流连接。

## Goals / Non-Goals

**Goals:**

- 选择摄像头后立即显示实时视频流，进入步骤时不再自动抓拍。
- 点击「抓拍」冻结当前视频帧、停止播放并显示照片；按钮变为「重新抓拍」。
- 点击「重新抓拍」丢弃冻结帧并恢复实时流；按钮恢复为「抓拍」。
- 切换摄像头、返回上一步或关闭向导时停止播放并清理冻结帧。
- 保存继续走现有 `POST /faces/{name}/register`，无人脸与保存失败的处理不变。
- 在实时流不可用或尚无可用帧时仍能完成抓拍，不因环境差异卡死流程。

**Non-Goals:**

- 不修改后端注册、人脸检测或裁剪逻辑。
- 不新增「从录像选择某一时刻」的能力。
- 不实现音频、双向对讲或云台控制。
- 不改变本地上传流程与请求格式。
- 不新增第三方视频或截图依赖。

## Decisions

### 复用 `LivePlayer` 与 `useCameraLiveMode`

在向导内渲染 `LivePlayer`，用 `useCameraLiveMode` 为当前摄像头解析首选模式，`streamName` 取该摄像头 `live.streams` 的第一个流。这样 WebRTC、MSE、JSMpeg 的选择、重连、错误处理与线上 Live 视图保持一致，也自动继承 `config.live.mode` 的用户偏好。

播放器参数使用 `showStillWithoutActivity={false}`、`playAudio={false}`、`playInBackground={false}`、`useWebGL={false}`，并保持 `autoLive` 为默认的 `true`。`showStillWithoutActivity=false` 让播放不受移动侦测活跃度限制，始终尝试实时流；`useWebGL=false` 让 JSMpeg 使用 2D canvas，保证 `canvas.toDataURL` 能取到有效像素。不能传 `autoLive={false}`：`LivePlayer` 在该值为假时会直接不渲染播放器（`player = null`），实时流将无法出现。

备选方案：

- 每次点击抓拍调用 `latest.jpg`：实现最简，但抓到的不是用户正在看的画面，且已有类似行为正是本次要修正的问题。
- 引入独立的 jsmpeg/MSE 播放器：与现有播放器逻辑重复，还要自行处理模式降级。
- 使用截图库对 DOM 截图：需要新依赖，且会把 UI 叠加层一起截入。

### 以「播放器卸载 + 冻结图」表示抓拍状态

抓拍成功后保存冻结帧数据并卸载 `LivePlayer`，用 `<img>` 显示冻结帧。卸载会停止解码与网络接收，避免抓拍后串流继续运行；「重新抓拍」只需清空冻结帧，播放器重新挂载即可恢复实时流。状态由 `snapshot` 是否存在派生，不额外维护布尔状态，避免按钮文案与实际播放状态不一致。

### 抓拍优先取播放器像素，失败回退 `latest.jpg`

在 `snapshotUtil` 新增按容器抓拍的辅助函数：优先找容器内可用的 `<video>`（MSE / WebRTC），用 `grabVideoSnapshot` 绘制当前帧；否则找宽高大于 0 的 `<canvas>`（JSMpeg），调用 `toDataURL("image/jpeg", 0.9)` 并转成 Blob；两者都不可用时返回失败，由向导回退到 `fetchCameraSnapshot(camera)`。回退保证未启用 restream 或播放器尚未出帧时仍能保存样本。

结果统一为现有 `SnapshotResponse`（`dataUrl`、`blob`、`contentType`），因此 `snapshotToFile` 与注册请求无需改动。预览直接使用 `dataUrl`，不创建对象 URL，减少清理路径。

### 摄像头切换与请求序号

切换摄像头时清空冻结帧并让播放器以新 `camera` 重新挂载。抓拍是同步读取 DOM，不需要取消请求；保留现有 `captureId` 仅用于回退快照的异步结果，防止旧摄像头的响应覆盖新状态。

### 布局与文案

实时画面使用固定宽高比的容器（按摄像头 `detect` 宽高比，缺省 16:9），黑色背景，圆角与现有预览一致。按钮在实时状态显示「抓拍」，冻结状态显示「重新抓拍」；「保存为样本」仅在存在冻结帧时可用。新增「实时画面」辅助文案与冻结帧的 `alt` 文案，中英文案写入 `views/faceLibrary`。

## Risks / Trade-offs

- **浏览器自动播放策略或 WebRTC 协商失败** → `LivePlayer` 已处理播放错误；抓拍回退到 `latest.jpg`，用户仍可完成注册。
- **JSMpeg 使用 WebGL 时 canvas 读出为黑帧** → 向导内固定 `useWebGL={false}`。
- **用户点击抓拍时播放器尚未出帧** → 回退到 `latest.jpg`；不新增阻塞式加载门槛。
- **MSE/WebRTC 画面比例与容器不一致** → 容器按摄像头检测分辨率设置宽高比，播放器内部自行适配。
- **对话框内同时存在多个播放器导致重复连接** → 仅渲染当前选中摄像头的一个 `LivePlayer`，关闭步骤或抓拍后即卸载。
- **移动端弹层高度不足** → 移动端使用现有 `MobilePage`，画面容器限制最大高度并可滚动。

## Migration Plan

无后端或配置迁移。上线后打开新建人脸向导即可使用新交互；回滚前端版本即恢复旧的静态快照抓拍。

## Open Questions

无。
