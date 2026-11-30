# Spec Delta

## Purpose

Add a local, untracked go2rtc configuration overlay so Xiaomi account tokens persist across restarts without entering version control.

## ADDED Requirements

### Requirement: go2rtc 本地配置覆盖层

The dev harness SHALL start go2rtc with an untracked local configuration file before the tracked `.devrun/go2rtc.yaml`, so that credentials written by the go2rtc WebUI persist locally and remain outside Git.

#### Scenario: 本地文件不存在

- **WHEN** 开发者启动 `.devrun` 链路且本地覆盖文件不存在
- **THEN** harness SHALL 创建空的本地覆盖文件
- **AND** 该文件 SHALL 被 `.gitignore` 忽略

#### Scenario: WebUI 登录后 token 持久化

- **WHEN** 开发者通过 `http://<host>:1984/` 完成小米账号登录
- **THEN** go2rtc 写入的 `xiaomi:` token SHALL 保存在本地覆盖文件中
- **AND** 受版本控制的 `.devrun/go2rtc.yaml` SHALL 保持不变

#### Scenario: 两层配置合并

- **WHEN** go2rtc 同时加载本地覆盖文件和基础配置
- **THEN** 基础配置中的测试流 SHALL 仍然可用
- **AND** 本地覆盖文件中的 `xiaomi:` 账号和流 SHALL 可用
