## Why

摄像头人脸样本已经改为实时流预览，但异常恢复后的提示与回退行为仍不完整：播放器短暂报错后即使恢复，错误横幅也会一直保留；播放器帧不可用时静默回退到 `latest.jpg`，用户可能保存一张并非点击瞬间的画面；实时模式探测完成前就会挂载播放器，模式变化会导致播放器重建和重复连接。

## What Changes

- 播放器开始正常播放时通知父组件，人脸抓拍向导随之清除过期的错误提示。
- 抓拍回退到 `latest.jpg` 时，在向导内明确提示当前画面并非实时帧，避免用户在不知情的情况下保存旧画面。
- 等实时模式解析完成后再挂载播放器，避免 `jsmpeg` 到 `mse`/`webrtc` 的模式切换触发不必要的重建。
- 补充对应 i18n 文案、Playwright 覆盖与文档说明。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `face-recognition-training`: 新增实时预览的恢复、回退提示与首次连接稳定性要求，现有抓拍与保存行为保持不变。

## Impact

- `web/src/components/overlay/detail/FaceCreateWizardDialog.tsx`
- `web/src/components/player/LivePlayer.tsx`（新增可选的播放开始回调）
- `web/public/locales/en/views/faceLibrary.json`
- `web/public/locales/zh-CN/views/faceLibrary.json`
- `web/e2e/specs/face-library.spec.ts`
- `docs/docs/configuration/face_recognition.md`
- 不涉及后端 API、配置结构或存储格式
