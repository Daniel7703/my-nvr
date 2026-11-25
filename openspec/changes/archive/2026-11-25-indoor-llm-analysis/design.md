# Design

## Context

模板库与解析机制已在 `activity-context-profiles` 与 `subway-station-activity-context` 两个 change 中完成。本 change 只调整部署配置，不改代码。

现状：单路 webcam，室内开放办公区，主要人物是已注册的鹏哥；全局 `review.genai` 只有 `enabled`、`detections`、`preferred_language` 三项，其余全部走默认值。

## Goals / Non-Goals

**Goals:**

- 让 Review 分析贴合室内办公场景，输出更短、更贴近实际关注点
- 让关注点进入结构化输出，恢复时间线复盘的可用性
- 去掉室内不成立的对象与误配的提供者角色

**Non-Goals:**

- 不修改任何产品代码
- 不调整识别与人脸相关阈值
- 不为每台相机维护不同口径（当前只有一路办公摄像头）

## Decisions

### 决策 1：在全局配置场景，不在相机级

当前只有 webcam 一路室内摄像头，全局配置即可覆盖；相机级覆盖能力已由模板库提供，将来增加室外摄像头时再按相机指定。

### 决策 2：关注点复用模板默认值

`indoor_office` 模板自带三条关注点，`additional_concerns` 留空即自动使用。这样配置里不需要重复维护措辞，换模板时关注点同步变化。

### 决策 3：使用 annotated_frames 与 concise

`annotated_frames` 提供帧号与动作注释，适合描述坐下、起身、走动这类时序；代价是受 `MAX_ANNOTATED_FRAMES` 限制，长片段会抽稀。`concise` 替换默认的长篇报告腔，符合"看一眼就知道发生了什么"的用途。

### 决策 4：标签收敛到人员

`car` 在室内不出现，保留只会造成困惑；`cup` 容易被当作 alert 触发一次完整 GenAI 调用，降级为普通跟踪对象。

### 决策 5：移除 volce 的 embeddings 角色

`volce` 走 OpenAI 兼容客户端，`supports_embeddings` 为 `False`，`embed()` 返回空列表。语义搜索保持默认的本地 Jina 模型，与该角色无关。

## Risks / Trade-offs

- **[annotated_frames 增加 token 消耗]** 长片段帧数受上限约束，必要时改回 `frames`。
- **[concise 可能丢失细节]** 如后续需要更完整的事件叙述，切换到 `detailed`。
- **[移除 cup 告警后可能漏掉异常]** 杯子本身不是安全事件，人员相关告警仍然保留。
- **[配置改动需要重启]** Review 处理器不订阅配置更新，改完必须重启后端。

## Migration Plan

1. 修改 `config/config.yml` 的 `objects.track`、`review`、`genai.volce.roles`
2. 同步 `config/config.example.yml`
3. 重启后端
4. 验证 `/api/config` 各字段与新值一致，且启动日志无配置错误

回滚：还原上述三个段落并重启。
