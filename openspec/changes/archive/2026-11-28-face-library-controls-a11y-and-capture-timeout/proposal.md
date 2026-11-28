## Why

人脸库仍有多个仅显示图标的操作按钮没有可访问名称，读屏和移动端用户无法识别；摄像头快照请求没有超时或取消，`latest.jpg` 卡住时抓拍会一直转圈；实时模式尚未解析完成时 Capture 已可点击，必然触发带标记的 `latest.jpg` 回退，行为不够直观。

## What Changes

- 为删除选中项、重命名集合、删除集合等图标按钮补充本地化 `aria-label` 与 `title`，图标标记 `aria-hidden`。
- 为 `fetchCameraSnapshot` 增加有界超时与取消机制，超时后结束抓拍状态并给出可读反馈。
- 在实时模式解析完成、播放器可挂载之前禁用 Capture，并说明正在准备实时画面。
- 扩展 Playwright 覆盖，验证移动端按钮名称、超时恢复和抓拍前置状态。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `face-recognition-training`: 增加人脸库其余操作按钮的可访问名称、抓拍请求超时和抓拍前置状态要求。

## Impact

- `web/src/pages/FaceLibrary.tsx`
- `web/src/components/overlay/detail/FaceCreateWizardDialog.tsx`
- `web/src/utils/snapshotUtil.ts`
- `web/public/locales/en/views/faceLibrary.json`
- `web/public/locales/zh-CN/views/faceLibrary.json`
- `web/e2e/specs/face-library.spec.ts`
- `docs/docs/configuration/face_recognition.md`
- 不改变注册接口、权限模型或后端抓拍接口
