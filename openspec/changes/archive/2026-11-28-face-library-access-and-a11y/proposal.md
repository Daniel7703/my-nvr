## Why

人脸库的入口在移动端只显示图标，没有可访问名称，屏幕阅读器无法识别，移动端摄像头抓拍流程也因此完全没有自动化覆盖。管理员访问控制已在 `App.tsx` 的 `/faces` 路由上通过 `ProtectedRoute requiredRoles={["admin"]}` 生效，直接访问 URL 会被重定向到未授权页面，因此本变更只需要补齐可访问名称与移动端测试覆盖。

## What Changes

- 为移动端人脸库的 Add Face、Upload Image 等图标按钮补充本地化的 `aria-label` 与提示文本，保持桌面端现有可见文案不变。
- 让人脸库摄像头抓拍的 Playwright 用例在桌面和移动端都能运行，覆盖新增的可访问名称。
- 同步更新相关文档说明。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `face-recognition-training`: 新增人脸库入口的可访问名称与移动端抓拍覆盖要求，摄像头抓拍和样本注册行为保持不变。

## Impact

- `web/src/pages/FaceLibrary.tsx`
- `web/e2e/specs/face-library.spec.ts`
- `web/public/locales/en/views/faceLibrary.json`
- `web/public/locales/zh-CN/views/faceLibrary.json`
- `docs/docs/configuration/face_recognition.md`
- 不涉及后端 API、权限模型或路由守卫变更，`/faces` 已经仅限管理员访问
