# Tasks: face-library-controls-a11y-and-capture-timeout

## 1. 剩余图标按钮的无障碍名称

- [x] 1.1 删除选中项按钮添加 `aria-label` 与 `title`，复用 `button.deleteFaceAttempts`，图标标记 `aria-hidden`
- [x] 1.2 集合重命名按钮添加 `aria-label` 与 `title`，复用 `button.renameFace`，保留现有 Tooltip
- [x] 1.3 集合删除按钮添加 `aria-label` 与 `title`，复用 `button.deleteFace`，图标标记 `aria-hidden`
- [x] 1.4 确认桌面端可见文字和移动端布局不变，不新增重复翻译键

## 2. 快照请求超时与取消

- [x] 2.1 `fetchCameraSnapshot` 接受可选 `AbortSignal`，并在内部设置约 8 到 10 秒超时
- [x] 2.2 超时或中止返回可区分的错误信息，不抛出未处理异常
- [x] 2.3 `FaceCreateWizardDialog` 用 `AbortController` 管理当前抓拍请求，在重拍、切换摄像头和卸载时取消
- [x] 2.4 保留 `captureId` 的迟到响应保护，并确保 `finally` 不会清除新请求的 `isCapturing`
- [x] 2.5 超时或失败时显示可读提示，用户可以重新抓拍或改用本地上传

## 3. 抓拍前置状态

- [x] 3.1 Capture 的禁用条件加入 `!preferredLiveMode`，模式解析完成前不可点击
- [x] 3.2 禁用时显示“正在准备实时画面”的本地化说明
- [x] 3.3 模式解析完成且播放器挂载后恢复 Capture；播放器后续报错仍允许回退抓拍并显示来源提示

## 4. 测试、文档与验证

- [x] 4.1 更新 `face-library.spec.ts`，用可读名称定位删除选中项、重命名集合和删除集合按钮
- [x] 4.2 增加快照请求挂起后超时、加载态结束和可重试的 Playwright 覆盖
- [x] 4.3 增加模式解析前 Capture 禁用、播放器出现后启用的断言
- [x] 4.4 更新 `docs/docs/configuration/face_recognition.md`，说明抓拍超时与实时画面准备状态
- [x] 4.5 运行 `npx tsc --noEmit`、`npm run lint`、`npm run i18n:extract:ci`、`npm run e2e:build` 和 `openspec validate face-library-controls-a11y-and-capture-timeout --strict`
- [x] 4.6 运行 `face-library.spec.ts` 的桌面与移动项目，确认无回归
