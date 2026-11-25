# Tasks

## 1. 分析口径与输出风格

- [x] 1.1 在 `config/config.yml` 的全局 `review.genai` 增加 `activity_context: indoor_office`
- [x] 1.2 同段增加 `frame_mode: annotated_frames` 与 `response_style: concise`
- [x] 1.3 把 `preferred_language` 从 `CN` 改为 `Chinese (Simplified)`

## 2. 对象与告警范围

- [x] 2.1 从 `objects.track` 移除 `car`，保留 `person` 与 `cup`
- [x] 2.2 把 `review.alerts.labels` 收敛为 `[person]`
- [x] 2.3 确认 `review.detections.labels` 仍为 `[person]`

## 3. 提供者角色

- [x] 3.1 从 `genai.volce.roles` 移除 `embeddings`，保留 `descriptions` 与 `chat`

## 4. 同步、验证与归档

- [x] 4.1 同步 `config/config.example.yml` 对应段落
- [x] 4.2 校验两个配置文件的 YAML 可解析，并重启后端确认无配置错误
- [x] 4.3 读取 `/api/config` 确认 `activity_context`、`frame_mode`、`response_style`、`preferred_language`、`alerts.labels`、`volce.roles` 均为新值
- [x] 4.4 确认 `debug/clips/faces/train/` 继续写入 `鹏哥-*` 样本，人脸识别未受影响
- [x] 4.5 运行 `openspec validate indoor-llm-analysis --strict`

## Workflow follow-up

- 运行 `/opsx-verify-change` 校验实现与工件一致
- 运行 `/opsx-archive-change` 归档本 change

## 验证记录（2026-11-25）

- `config/config.yml` 与 `config/config.example.yml` 均已用 `yaml.safe_load` 解析通过
- 重启后启动日志出现 `Starting Frigate (0.19.0-d20d6dcf7)` 与 `Loaded arcface model on OpenVINO GPU`，无 `ValueError`
- `GET /api/config` 实测：`activity_context=indoor_office`、`frame_mode=annotated_frames`、`response_style=concise`、`preferred_language=Chinese (Simplified)`、`objects.track=[person, cup]`、`review.alerts.labels=[person]`、`genai.volce.roles=[descriptions, chat]`
- webcam 相机继承全局四项 genai 设置，同时保留自身 `image_source: recordings`；`additional_concerns` 为空，运行时回退到 indoor_office 的 3 条默认关注点
