# Design: face-live-preview-resilience

## Context

`FaceCreateWizardDialog` 的摄像头步骤已经复用 `LivePlayer` 显示实时画面，并在抓拍时优先读取播放器中的 video/canvas，失败后回退到 `latest.jpg`。当前存在三个影响可信度的问题：

- `liveError` 只在重新抓拍、切换摄像头或关闭向导时清除。播放器短暂报错后恢复，错误提示仍然覆盖画面。
- 回退到 `latest.jpg` 时界面没有任何标记，用户可能把旧快照当成当前实时画面保存。
- `useCameraLiveMode` 在配置解析后通过 effect 写入首选模式，对话框在写入前用 `"jsmpeg"` 兜底，模式确定后可能重新挂载播放器，造成闪烁和重复连接。

## Goals / Non-Goals

**Goals:**

- 播放恢复后自动清除过期的实时画面错误提示。
- 让回退抓拍的结果可被识别，并在重新抓拍后清除标记。
- 实时模式解析完成后再挂载播放器，避免重复连接。
- 保持保存路径仍为 `POST /faces/{name}/register`，不改变后端。

**Non-Goals:**

- 不改变摄像头权限模型、配置结构或注册接口。
- 不增加录像回放取帧、音频、对讲或云台能力。
- 不引入新的播放器依赖或重写 `LivePlayer` 的播放模式选择。

## Decisions

### 1. 通过 `LivePlayer` 的播放开始回调清除错误

在 `LivePlayerProps` 增加可选的 `onPlaybackStart?: () => void`。WebRTC、MSE、JSMpeg 三个模式在现有 `onPlaying` 处理里同时调用内部 `playerIsPlaying` 和父级回调。回调只在真实播放开始时触发，不因组件挂载触发。

对话框传入 `onPlaybackStart={() => setLiveError(false)}`。回调可能是幂等的，重复触发不会产生状态抖动。

### 2. 记录抓拍来源并在冻结画面上标注

在对话框内新增 `snapshotSource: "player" | "fallback" | null`：

- 播放器捕获成功时设为 `"player"`。
- 回退 `fetchCameraSnapshot` 成功时设为 `"fallback"`。
- `resetCaptureState`、重新抓拍、切换摄像头、离开步骤时清空。

冻结画面左上角在 `fallback` 时显示 `steps.fallbackSnapshot` 提示。保存仍使用同一个 `SnapshotResponse`，文件名和注册请求不变。

### 3. 等首选模式解析后再挂载播放器

删除 `preferredLiveModes[camera] ?? "jsmpeg"` 的兜底判断。只有 `camera` 存在且 `preferredLiveModes[camera]` 有值时才渲染 `LivePlayer`；否则显示加载指示器。`useCameraLiveMode` 的 effect 会在 camera 配置可用后立即写入模式，因此等待时间很短。

切换摄像头时 `key` 仍使用 `${camera}-${streamName}`，`resetCaptureState` 同时清空错误和来源标记。

### 4. 错误状态与回退提示分离

`liveError` 只表示播放器当前报错，播放开始后清除；回退提示由 `snapshotSource` 决定，只出现在冻结画面上。这样恢复画面不会被旧的错误横幅遮挡，回退抓拍也不会留下常驻提示。

### 5. 文案与测试

在 `views/faceLibrary` 增加 `steps.fallbackSnapshot`（en: `Captured from the latest snapshot, not the live view.`，zh-CN: `当前画面来自最新快照，并非实时画面。`）。Playwright 覆盖：

- 进入摄像头来源时先显示加载/播放器，模式解析后只挂载一个播放器。
- 不注入可捕获画面时抓拍走 `latest.jpg`，冻结画面出现回退提示。
- 重新抓拍后回退提示消失。
- 播放器报错后再次播放，错误提示消失（通过触发播放器的 `playing` 事件或注入可播放元素验证）。

## Risks / Trade-offs

- **模式解析迟迟不完成**：界面会停在加载态。`useCameraLiveMode` 在配置存在时同步排定 effect，正常情况只有一帧；若配置缺失，对话框本来也无法抓拍。
- **回退提示增加视觉元素**：只在冻结帧上出现，保存后随步骤切换消失，不影响普通上传流程。
- **回调重复触发**：清除布尔状态是幂等的，不需要额外去重。
- **回退快照仍可能过期**：提示明确告知来源，用户可重新抓拍；不自动阻止保存，避免摄像头短暂离线时无法建档。

## Migration Plan

无数据迁移。前端行为变更随版本发布，旧配置和已保存的人脸样本不受影响。

## Open Questions

无。
