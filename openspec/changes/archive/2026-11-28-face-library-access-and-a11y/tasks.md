# Tasks: face-library-access-and-a11y

## 1. 移动端可读名称

- [x] 1.1 `FaceLibrary.tsx` 的 Add Face 按钮添加本地化 `aria-label` 与 `title`，图标标记 `aria-hidden`
- [x] 1.2 Upload Image 按钮采用相同处理，桌面端可见文字与布局保持不变
- [x] 1.3 确认两处文案复用 `views/faceLibrary` 现有键，不新增重复翻译

## 2. 摄像头 e2e 覆盖

- [x] 2.1 将摄像头 describe 中的桌面端专用 `test.skip` 移除，使用例在 desktop 和 mobile 项目运行
- [x] 2.2 用页面级可读名称打开向导与进入摄像头来源，移除对 `getByRole("dialog")` 的依赖
- [x] 2.3 保持抓拍、重新抓拍、切换摄像头、保存注册、无人脸错误和切回上传的断言
- [x] 2.4 运行桌面与移动项目，确认移动端向导的滚动和按钮定位稳定

## 3. 文档与验证

- [x] 3.1 更新 `docs/docs/configuration/face_recognition.md`，说明移动端入口与摄像头抓拍行为
- [x] 3.2 运行 `npx tsc --noEmit`、`npm run lint`、`npm run i18n:extract:ci`、`npm run e2e:build`
- [x] 3.3 运行 `web/e2e/specs/face-library.spec.ts` 的桌面与移动项目
- [x] 3.4 运行 `openspec validate face-library-access-and-a11y --strict`
