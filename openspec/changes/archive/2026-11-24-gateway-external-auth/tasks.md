# Tasks

## 1. 双端口骨架

- [x] 1.1 把监听端口改为可配置并同时启动内部与对外两个监听，验证 `ss -ltnp | grep -E ':(5000|8971)'` 同时出现两个监听项
- [x] 1.2 鉴权子请求的 `x-server-port` 改用所属监听的端口，验证网关日志中对 5000 的请求显示 `user=anonymous`、对 8971 的请求在未带 cookie 时显示鉴权失败
- [x] 1.3 网关自身仍能代理 WebSocket 与 go2rtc 路径，验证直播页在不登录的情况下走 5000 可正常出画面

## 2. 免鉴权白名单与响应头透传

- [x] 2.1 对登录、登出、首次登录重置三个路径跳过鉴权子请求，验证 `curl -X POST localhost:8971/api/login`（带 `X-CSRF-TOKEN: 1` 与 `{user,password}`）返回成功并带 `set-cookie`
- [x] 2.2 鉴权失败时透传状态码与 `Location`，成功时注入 `remote-user`/`remote-role`，验证未登录访问 `localhost:8971/api/config` 返回 401 且含 `location: /login`
- [x] 2.3 验证会话续期路径：登录后连续请求，`set-cookie` 在续期窗口内被回传且浏览器后续请求仍通过

## 3. 前端入口切换

- [x] 3.1 增加 `GATEWAY_AUTH_MODE=external|internal` 与前端代理目标联动，验证 external 模式下 `http://localhost:5173` 打开即跳转登录页
- [x] 3.2 在 `.devrun/README.md` 记录两种模式的启动方式与端口职责，验证按文档操作可从零进入登录页

## 4. 权限行为验证

- [x] 4.1 用 admin 账号登录，验证配置编辑、系统页、日志页可访问且 WebSocket 不被拒
- [x] 4.2 创建一个 viewer 角色用户并登录，验证配置编辑入口不可用、只读接口正常
- [x] 4.3 在 `auth.roles` 中为某角色限定摄像头范围后，验证该角色访问未授权摄像头的 `/vod`、`/clips`、直播地址均被拒绝
- [x] 4.4 记录一次完整验证结论到 change 的说明中，包含各角色可访问与不可访问的具体接口

## Workflow follow-up

- 按项目要求归档该 change，并确认 `openspec validate --all` 通过
