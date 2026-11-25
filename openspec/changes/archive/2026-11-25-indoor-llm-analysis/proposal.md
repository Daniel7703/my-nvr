# Proposal

## Why

场景模板库已经就绪，但部署仍在用住宅室外的判定口径，室内办公场景的 Review 分析拿不到贴合的业务信号。同时 `additional_concerns` 为空使结构化输出里没有关注点字段，时间线复盘接口恒返回"没有发现关注点"；告警标签里还留着室内不会出现的 car 和容易误触发的 cup。`genai.volce` 挂着 `embeddings` 角色，而该 provider 并不支持向量化，是随时可能被误用的死配置。

## What Changes

- 全局 `review.genai` 选择 `activity_context: indoor_office`
- `frame_mode` 改为 `annotated_frames`，让描述能引用帧号与动作先后
- `response_style` 改为 `concise`
- `preferred_language` 改为 `Chinese (Simplified)`
- 对象跟踪保留 `person` 与 `cup`，移除 `car`；`review.alerts.labels` 只留 `person`
- `genai.volce.roles` 去掉 `embeddings`
- 同步 `config/config.example.yml`
- 不修改任何产品代码

## Capabilities

### New Capabilities

- `indoor-review-analysis`: 室内办公部署的 Review 分析口径、输出风格、关注点与告警范围。

### Modified Capabilities

（无）

## Impact

- 配置：`config/config.yml`、`config/config.example.yml`
- 运行时行为：Review 描述改用室内办公模板；片段带帧号与时序注释；摘要更短；不再因为端杯子产生 alert；关注点能进入结构化输出
- 代码与 API：无变更
