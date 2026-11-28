# Design: face-library-access-and-a11y

## Context

人脸库的 `/faces` 路由已经在 `App.tsx` 中通过 `ProtectedRoute requiredRoles={["admin"]}` 保护，非管理员会跳转到 `/unauthorized`，因此本次不涉及访问控制改造。

剩余问题集中在移动端入口：`FaceLibrary` 的「Add Face」和「Upload Image」按钮在桌面端显示图标加文字，在移动端只显示图标，且没有 `aria-label` 或 `title`。屏幕阅读器无法读出按钮用途，Playwright 也只能依赖图标或位置定位，导致摄像头抓拍用例长期跳过移动端。

## Goals / Non-Goals

**Goals:**

- 移动端图标按钮具有稳定的可读名称，桌面端视觉保持不变。
- 摄像头抓拍流程在桌面和移动项目都可自动化验证。
- 保持现有管理员访问控制和后端权限不变。

**Non-Goals:**

- 不修改 `/faces` 路由守卫或权限模型。
- 不重新设计移动端人脸库布局。
- 不新增 API、配置项或依赖。

## Decisions

### 1. 为图标按钮补充本地化可读名称

在两个按钮上统一添加：

- `aria-label={t("button.addFace")}` / `aria-label={t("button.uploadImage")}`
- `title` 使用同一文案，便于鼠标悬停提示

图标组件加 `aria-hidden="true"`，避免重复朗读。桌面端仍然渲染可见文字，移动端继续隐藏文字，只改变无障碍名称，不改变布局。

复用现有 `views/faceLibrary` 的 `button.addFace` 与 `button.uploadImage` 文案，不新增翻译键。

### 2. 摄像头 e2e 改为页面级定位

移动端的向导使用 `MobilePage`，不是桌面端的 `Dialog`，现有 `getByRole("dialog")` 无法跨项目复用。测试改为：

- 用 `getByRole("button", { name: /add face/i })` 打开向导。
- 用页面级按钮名称完成名称步骤与「Capture from a camera」。
- 用 `[data-testid="face-sample-live"]`、`[data-testid="face-sample-player"]`、`[data-testid="face-sample-frozen"]` 判断状态。
- 保存和重新抓拍仍按按钮可读名称定位。

移除摄像头 describe 上仅桌面运行的 `test.skip`，让同一个用例在 desktop 和 mobile 项目执行。

### 3. 保持保存与错误流程不变

测试仍覆盖抓拍成功、切换摄像头重置、保存注册请求、无人脸错误提示和切回本地上传。移动端只改变入口定位方式，不改变向导内部行为。

## Risks / Trade-offs

- **`aria-label` 与可见文字重复**：桌面端读屏会使用 aria-label，文字与标签一致，不会产生歧义。
- **移动端页面没有 dialog 角色**：测试改用页面级定位，避免依赖具体容器角色；若后续移动端改为 Dialog，定位仍然有效。
- **移动端视口高度较小**：摄像头步骤可能出现滚动，测试在点击前使用 Playwright 自动滚动，必要时断言可见性而不是固定坐标。

## Migration Plan

无迁移。仅前端无障碍属性和测试调整，随版本发布生效。

## Open Questions

无。
