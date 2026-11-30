# Proposal

## Why

当前 Frigate 只能把手机当作普通 RTSP/HTTP 源，缺少配对、推流、状态和撤销能力。用户希望把鸿蒙 Next 手机作为临时或移动摄像头，通过 C+ 架构接入 Frigate，并接受浏览器前台亮屏。需要把这一场景做成可管理的产品能力，而不是手工拼接 URL。

采用 Web-only 交付可以避免鸿蒙原生 App 的开发、分发和 WebRTC 适配成本。浏览器发布页由 Frigate 托管，手机只需打开链接即可配对和推流。

## What Changes

- 新增手机摄像头配对流程：Frigate Web UI 创建 phone camera、空 go2rtc stream、一次性或可撤销发布 token，并展示二维码或配对链接。
- 新增 Web 发布页：Frigate 托管独立静态页，手机浏览器打开后使用 `getUserMedia` 和 WHIP 将 H.264 发布到 go2rtc，go2rtc 再以 RTSP 提供给 Frigate detect/record。
- 新增发布鉴权：scoped token 只能发布指定 phone stream，支持过期、撤销和状态查询。
- 新增手机摄像头管理：在线/离线状态、最后推流时间、删除、重新配对。
- 前端新增 Phone Camera 入口和向导，复用现有 camera wizard、ffprobe 测试和配置保存能力。
- 明确边界：仅支持前台亮屏推流，不支持锁屏、切后台或 7x24 无人值守；iOS 和 Android 客户端不在本次范围。
- 发布页是 `web/public` 下的独立静态页面，不经过 React 受保护路由；手机不需要登录 Frigate UI。
- 不新增鸿蒙 Next 客户端工程，不做 AppGallery 分发。

## Capabilities

### New Capabilities

- `phone-camera`: 手机摄像头从配对、发布、restream 到 Frigate 检测录像的完整行为，包括前台约束、token 生命周期、状态与撤销。

### Modified Capabilities

无。

## Impact

- Frigate 后端：新增 phone camera 配对、状态和撤销 API；扩展 go2rtc 发布鉴权；配置生成支持空 go2rtc stream。
- Frigate 前端：新增 Phone Camera 向导和设置入口，涉及 `web/src/components/settings/`、`web/src/types/cameraWizard.ts` 以及 `web/public/locales/{en,zh-CN}/views/settings.json`；新增 `web/public/phone-camera.html` 独立发布页。
- go2rtc/nginx：继续使用 `/api/go2rtc/webrtc` POST 代理；新增公开配对接口的 nginx 例外和限流；`auth_location.conf` 转发 `X-Phone-Camera-Token`；确认 8555 TCP/UDP、TLS 和空 stream `phone:` 的配置行为。
- 文档：补充手机摄像头前台使用限制、网络/TLS 要求和故障排查。
- 不涉及数据库 schema 变更；token 存储方式在 design 中决定。
