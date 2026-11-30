# xiaomi-camera Specification

## Purpose

Define how Frigate accepts Xiaomi camera credentials and go2rtc `xiaomi://` streams, and how it keeps those credentials out of API responses and logs.

## Requirements

### Requirement: Xiaomi go2rtc 配置透传

Frigate SHALL accept `go2rtc.xiaomi` account entries and `go2rtc.streams` sources using the `xiaomi://` scheme, and SHALL pass them to the generated go2rtc configuration without modification other than environment variable substitution and secret redaction.

#### Scenario: 配置包含 Xiaomi 账号与流

- **WHEN** `config.yml` 的 `go2rtc:` 段包含 `xiaomi:` 账号映射和 `xiaomi://` 流
- **THEN** Frigate 配置校验通过
- **AND** 生成的 go2rtc 配置保留账号映射和流 URL
- **AND** go2rtc 能以该流作为 Frigate 摄像头的 restream 源

#### Scenario: Xiaomi 源不被当作受限源

- **WHEN** 一个流使用 `xiaomi://` 源
- **THEN** 该源 SHALL NOT 被 `echo`、`expr` 或 `exec` 受限源检查拒绝
- **AND** 该流 SHALL 正常写入生成的 go2rtc 配置

### Requirement: Xiaomi 账号 token 脱敏

Frigate SHALL redact Xiaomi account token values in the configuration API response so that the token is not exposed to authenticated users who do not need it.

#### Scenario: 配置 API 不返回 token 明文

- **WHEN** 已认证用户请求 `GET /api/config`
- **THEN** `go2rtc.xiaomi` 中每个账号的 token 值 SHALL 被替换为固定掩码
- **AND** 响应中 SHALL NOT 出现 `V1:` 开头的 token 明文

#### Scenario: 日志不记录 token

- **WHEN** Frigate 解析包含 Xiaomi 账号的配置
- **THEN** 日志 SHALL NOT 输出 token 明文

### Requirement: 非侵入式 C700 接入

Frigate SHALL connect to the Xiaomi C700 through go2rtc's native Xiaomi source without requiring custom firmware, an RTSP toggle in Mi Home, or changes to the camera's cloud binding.

#### Scenario: 未开启 RTSP 的 C700

- **WHEN** C700 在米家 App 中没有 RTSP 开关
- **THEN** 用户仍可通过 go2rtc 的 `xiaomi://` 源接入
- **AND** 不需要刷机或解绑米家账号

### Requirement: C700 接入约束文档化

The system SHALL document the operational constraints for the Xiaomi C700: go2rtc 1.9.14 or newer, model `chuangmi.camera.81ac1`, H.265/OPUS media, internet access for key exchange, and host networking for Docker deployments.

#### Scenario: 文档包含 C700 必需条件

- **WHEN** 用户查阅 Xiaomi 摄像头配置文档
- **THEN** 文档说明 C700 的模型标识、go2rtc 版本、联网要求和 host 网络要求
- **AND** 文档说明默认 H.265 与浏览器直播的兼容性处理
