## 1. 抓拍工具

- [x] 1.1 `web/src/utils/snapshotUtil.ts` 新增按容器抓取的辅助函数：优先从容器内 `<video>` 取当前帧，其次从有有效尺寸的 `<canvas>` 取帧，统一返回 `SnapshotResponse`
- [x] 1.2 辅助函数在播放器无可用帧时返回明确失败原因，供向导回退到 `latest.jpg`；确认 JSMpeg 2D canvas 与 MSE/WebRTC video 两条路径均可生成可提交的 Blob

## 2. 向导实时预览与抓拍状态

- [x] 2.1 `FaceCreateWizardDialog` 引入 `LivePlayer` 与 `useCameraLiveMode`，选择摄像头后渲染实时视频流，删除进入步骤即调用 `fetchCameraSnapshot` 的自动抓拍副作用
- [x] 2.2 实时状态显示「抓拍」；点击后冻结当前帧、卸载播放器并显示照片，按钮变为「重新抓拍」；「保存为样本」仅在冻结状态可用
- [x] 2.3 点击「重新抓拍」清空冻结帧并重新挂载播放器恢复实时流，按钮恢复为「抓拍」，且不提交任何样本
- [x] 2.4 切换摄像头时停止旧流、丢弃冻结帧并显示新摄像头实时流；关闭向导、重置向导或从图片步骤返回名称步骤时停止播放并清理冻结帧
- [x] 2.5 无法从播放器取得帧时回退到 `fetchCameraSnapshot`；回退失败、无人脸或保存失败时保留当前状态并允许重新抓拍或改用本地上传
- [x] 2.6 确认保存仍通过 `snapshotToFile` 与 `POST /faces/{name}/register`，本地上传分支与成功后的列表刷新行为不变

## 3. 文案与布局

- [x] 3.1 在 `views/faceLibrary` 的中英文案中补充实时画面标签、视频不可用提示与冻结帧替代文本，沿用现有「抓拍 / 重新抓拍 / 保存为样本」键
- [x] 3.2 实时画面容器按摄像头检测宽高比展示，使用黑色背景与圆角，限制移动端最大高度，避免弹层溢出

## 4. 自动化测试

- [x] 4.1 更新 `web/e2e/specs/face-library.spec.ts` 的抓拍用例：选择摄像头后出现实时画面容器，进入步骤不触发注册请求
- [x] 4.2 用注入的 canvas 模拟可抓取帧，点击「抓拍」后断言冻结照片可见、按钮变为「重新抓拍」且播放器停止
- [x] 4.3 断言点击「重新抓拍」恢复实时容器、照片消失、按钮恢复为「抓拍」，且仍未提交样本
- [x] 4.4 断言切换摄像头会丢弃冻结帧并重建实时画面；抓拍后「保存为样本」仍提交到 `faces/{name}/register`
- [x] 4.5 保留无人脸错误的断言：错误提示可见、冻结状态保留、仍可重新抓拍或切回本地上传
- [x] 4.6 运行 desktop 与 mobile 的人脸库 Playwright 用例并确认全部通过

## 5. 文档与全量验证

- [x] 5.1 更新 `docs/docs/configuration/face_recognition.md`：说明实时流预览、抓拍冻结、重新抓拍，以及实时流不可用时回退静态快照
- [x] 5.2 运行 `npx tsc --noEmit`、`npm run lint`、`npm run i18n:extract:ci`、`npm run build` 与 `npm run e2e:build`
- [x] 5.3 在浏览器实测选择相机、实时预览、抓拍、重新抓拍、保存与错误提示，并运行 `openspec validate face-sample-live-capture --strict`
