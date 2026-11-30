# Tasks

## 1. 配置透传与校验

- [x] 1.1 确认 `RestreamConfig` 接受 `go2rtc.xiaomi` 和 `xiaomi://`，补充 `create_config.py` 透传测试
- [x] 1.2 确认 `is_restricted_go2rtc_source` 不拦截 `xiaomi://`，补充测试
- [x] 1.3 在 `config/config.yml` 增加注释示例，使用占位符而不是真实 token

## 2. 凭据脱敏

- [x] 2.1 在 `_redact_go2rtc_credentials` 中脱敏 `go2rtc.xiaomi` 的 token
- [x] 2.2 增加 `/api/config` 测试，确认响应不含 `V1:` 明文
- [x] 2.3 检查配置解析和错误路径的日志不输出 token

## 3. 开发链路覆盖层

- [x] 3.1 新增 `.devrun/go2rtc.local.yaml.example`，并在 `.devrun/.gitignore` 忽略实际文件
- [x] 3.2 更新 `.devrun/inner.sh`：本地文件不存在时创建，并作为第一个 `-config` 传入
- [x] 3.3 更新 `.devrun/README.md`，说明登录、token 持久化和不提交原则
- [x] 3.4 验证 WebUI 登录写入本地文件，基础测试流仍然加载

## 4. 文档

- [x] 4.1 新增 `docs/docs/configuration/xiaomi_camera.md`
- [x] 4.2 更新 `docs/sidebars.ts`
- [x] 4.3 文档覆盖 C700 型号、go2rtc 版本、区域、`subtype`、host 网络、H.265 转码、联网取密钥和安全提醒

## 5. 验证

- [x] 5.1 运行定向后端测试
- [x] 5.2 运行 `ruff format --check` 和 `ruff check`
- [x] 5.3 运行 `npx --no-install openspec validate "xiaomi-c700-camera" --strict`
- [x] 5.4 手工验证：登录、`/api/xiaomi` 设备列表、`ffprobe`、Frigate 直播和录像
- [x] 5.5 确认 `git status` 不包含 token 或本地覆盖文件
