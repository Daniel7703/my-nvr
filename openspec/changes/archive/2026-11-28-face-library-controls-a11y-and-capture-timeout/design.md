# Design: face-library-controls-a11y-and-capture-timeout

## Context

人脸库的主操作按钮已经在上一轮补充了可访问名称，但删除选中项、集合重命名和集合删除仍是纯图标按钮。集合按钮依赖 `Tooltip`，而 tooltip 不是稳定的无障碍名称。摄像头抓拍流程复用 `fetchCameraSnapshot`，该函数没有超时或取消参数；`latest.jpg` 卡住时 `isCapturing` 会一直为真。播放器现在只在实时模式解析后挂载，但 Capture 只检查 `camera` 和 `isCapturing`，模式解析期间仍可点击，必然走 `latest.jpg` 回退。

## Goals / Non-Goals

**Goals:**

- 人脸库剩余图标按钮具备本地化可访问名称。
- 快照请求有有界等待时间，并在重置、切换摄像头或关闭向导时取消。
- Capture 在实时模式解析完成前禁用并说明原因。
- 覆盖移动端可访问名称、抓拍超时和前置状态。

**Non-Goals:**

- 不改变人脸注册接口、权限模型或快照接口。
- 不重新设计人脸库布局或集合操作菜单。
- 不改变 `latest.jpg` 回退本身的可用性。

## Decisions

### 1. 复用现有文案键补充无障碍名称

在 `FaceLibrary.tsx` 中为三个按钮添加：

- 删除选中项：`aria-label={t("button.deleteFaceAttempts")}`、`title` 同文案。
- 重命名集合：`aria-label={t("button.renameFace")}`、`title` 同文案。
- 删除集合：`aria-label={t("button.deleteFace")}`、`title` 同文案。

对应图标加 `aria-hidden="true"`，避免重复朗读。桌面端可见文字保持不变，移动端继续只显示图标，只增加无障碍名称。复用 `views/faceLibrary` 现有键，不新增翻译。Tooltip 继续保留作为视觉提示。

### 2. 快照请求接受外部信号并在内部设置超时

`fetchCameraSnapshot(name, signal?: AbortSignal)` 接受调用方信号，并在内部创建超时控制器，合并两个信号：

- 外部信号用于重置、切换摄像头和关闭向导。
- 内部超时约 8 到 10 秒，超时返回 `{ success: false, error: "Snapshot request timed out" }`。

`FaceCreateWizardDialog` 用一个 `AbortController` ref 管理当前请求；`capture()` 开始时创建新控制器，`resetCaptureState`、摄像头切换和卸载时调用 `abort()`。现有 `captureId` 继续用于丢弃迟到响应，`finally` 只在当前请求仍有效时清除 `isCapturing`，避免旧请求结束新请求的加载态。

超时或失败时通过现有 toast 机制显示可读原因，用户仍可重新抓拍或切换本地上传。

### 3. Capture 以实时模式解析完成为前置条件

Capture 的禁用条件改为：

```ts
const captureDisabled = !camera || isCapturing || !preferredLiveMode;
```

按钮在禁用时显示 `steps.preparingLive` 提示（新增中英文案）。模式解析完成后按钮可用；即使播放器之后报错，用户仍可抓拍并走带标记的 `latest.jpg` 回退。这样既避免必然回退的误操作，也保留摄像头异常时的建档能力。

### 4. 测试策略

- Playwright 用 `getByRole("button", { name: /delete faces/i })` 等可读名称定位，验证移动端按钮名称。
- 拦截 `latest.jpg` 并保持挂起，验证超时后加载态结束、提示出现、可重新抓拍。
- 进入摄像头步骤后，在模式解析前断言 Capture 禁用且有说明；播放器出现后断言可用。
- 保留现有的抓拍、重拍、切换摄像头、保存注册和无人脸错误断言。

## Risks / Trade-offs

- **超时时间过短**：慢速网络下可能过早回退。选择 8 到 10 秒，并在超时后允许重试；不自动保存失败结果。
- **中止请求导致后端日志噪音**：客户端 abort 会取消浏览器请求，后端可能记录客户端断开；属于预期行为。
- **模式解析长期不完成**：Capture 会一直禁用。实时模式解析依赖本地配置，正常只有一帧；若配置缺失，向导本身也无法建立播放器，应显示加载或错误状态。
- **aria-label 与可见文字重复**：桌面端读屏使用 aria-label，文本与标签一致，不产生歧义。

## Migration Plan

无数据迁移。仅前端无障碍属性和抓拍状态变更，随版本发布生效。回滚时恢复按钮属性和禁用条件即可，不影响已保存样本。

## Open Questions

无。
