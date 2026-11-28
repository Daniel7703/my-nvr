# Tasks: face-live-preview-resilience

## 1. LivePlayer 播放开始回调

- [x] 1.1 在 `LivePlayerProps` 增加可选 `onPlaybackStart?: () => void`，并在组件内与现有 `playerIsPlaying` 一起在真实播放开始时调用
- [x] 1.2 确认 WebRTC、MSE、JSMpeg 三种模式的 `onPlaying` 路径都会触发该回调，且不会因挂载或暂停触发

## 2. 对话框恢复与回退状态

- [x] 2.1 `FaceCreateWizardDialog` 传入 `onPlaybackStart`，播放恢复时清除 `liveError`，错误横幅随之消失
- [x] 2.2 新增 `snapshotSource` 状态，播放器捕获记为 `player`，`latest.jpg` 回退记为 `fallback`，`resetCaptureState` 统一清空
- [x] 2.3 冻结画面在回退抓拍时显示 `steps.fallbackSnapshot` 提示，重新抓拍、切换摄像头、离开步骤后提示消失
- [x] 2.4 删除 `preferredLiveModes[camera] ?? "jsmpeg"` 兜底，模式解析前显示加载态，解析后只挂载一次播放器
- [x] 2.5 在 `views/faceLibrary` 的中英文案中补充回退提示，并确认保存流程仍使用 `snapshotToFile` 与注册接口

## 3. 测试

- [x] 3.1 更新 `face-library.spec.ts` 摄像头场景，覆盖没有可捕获画面时回退到 `latest.jpg` 并显示回退提示
- [x] 3.2 增加重新抓拍后回退提示消失、实时画面恢复的断言
- [x] 3.3 验证进入摄像头来源时播放器在模式解析后只挂载一次，不出现重复实例
- [x] 3.4 增加播放器报错后恢复播放会清除错误提示的覆盖，或说明无法稳定自动化的部分并保留手动验证步骤

## 4. 文档与验证

- [x] 4.1 更新 `docs/docs/configuration/face_recognition.md`，说明回退抓拍提示与实时画面恢复行为
- [x] 4.2 运行 `npx tsc --noEmit`、`npm run lint`、`npm run i18n:extract:ci`、`npm run e2e:build`
- [x] 4.3 运行 `web/e2e/specs/face-library.spec.ts` 的桌面与移动项目，确认无回归
- [x] 4.4 运行 `openspec validate face-live-preview-resilience --strict`
