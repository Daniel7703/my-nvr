## Why

新建人脸向导的摄像头来源目前进入抓拍步骤就请求一次 `latest.jpg` 并直接显示静态预览，用户无法确认按下按钮那一刻的画面，看到的也可能是缓存或较早的帧。用户需要先看到实时视频流，再主动抓拍当前帧；抓拍后应保留该帧供确认与保存，并可重新抓拍回到实时流。

## What Changes

- 人脸新建向导的摄像头来源改为显示所选摄像头的实时视频流预览，复用 Live 视图的播放器与串流模式解析，不再在进入步骤时自动抓取静态图。
- 点击「抓拍」时冻结当前视频帧，停止播放并显示抓拍照片；按钮随即变为「重新抓拍」。
- 点击「重新抓拍」时丢弃冻结帧、重新建立实时视频流，按钮恢复为「抓拍」。
- 切换摄像头、离开图片步骤或关闭向导时停止播放并清理冻结帧，避免后台串流继续运行。
- 保存仍通过现有 `POST /faces/{name}/register` 提交冻结帧，后端继续负责人脸检测与裁剪；无人脸或保存失败时保留冻结帧并允许重新抓拍或改用本地上传。
- 若播放器尚无可抓取的视频帧（例如环境不支持串流），抓拍 MUST 回退到现有 `latest.jpg` 快照接口，保证非 restream 环境仍可保存样本。
- 更新 Playwright 人脸库用例与相关文档，覆盖实时预览、抓拍冻结、重新抓拍和保存。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `face-recognition-training`: 「新建人脸时支持从摄像头抓拍样本」的要求改为先显示实时视频流，再由用户抓拍冻结帧，并可通过「重新抓拍」恢复实时流。

## Impact

- 前端：`web/src/components/overlay/detail/FaceCreateWizardDialog.tsx`、`web/src/utils/snapshotUtil.ts`、`web/public/locales/{en,zh-CN}/views/faceLibrary.json`。
- 复用现有播放器组件与 `useCameraLiveMode`，不新增依赖。
- 不修改后端接口、数据库或配置结构。
- 测试：`web/e2e/specs/face-library.spec.ts`。
- 文档：`docs/docs/configuration/face_recognition.md`。
