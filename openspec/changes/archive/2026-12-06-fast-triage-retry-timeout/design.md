# Design

## Context

参见 `proposal.md` 的 Why。当前快速研判由 `review_descriptions.py` 在 Review 的 `new`/`update` 消息上调度一次，使用固定常量 `FAST_TRIAGE_TOTAL_BUDGET = 12.0` 和 `FAST_TRIAGE_MODEL_TIMEOUT = 8.0`。超时后 worker 仍可能被 OpenAI SDK 的两次自动重试占用约 27 秒；`_release_fast_triage(camera, review_id)` 只按 review ID 释放 inflight，无法区分同一 Review 的新旧尝试。配置模型 `FastTriageConfig` 目前只有启用、区域、冷却和通知字段。

## Goals / Non-Goals

**Goals:**

- 让快速研判的模型超时、总预算、重试间隔和最大尝试次数可按相机配置。
- 在长时间 Review 中周期性地重新研判，直到命中、达到上限或 Review 结束。
- 快速研判请求显式关闭 thinking，并禁用 OpenAI SDK 自动重试。
- 保证同一相机最多一个在途请求，旧尝试的迟到结果不会覆盖新结果。
- 保持通知、完整摘要和其他 GenAI 调用行为不变。

**Non-Goals:**

- 不改变快速研判的三类行为语义（摔倒、打架、翻越围栏）和“可能发生，需人工复核”的文案。
- 不改变 Review severity、告警标签或通知渠道。
- 不为快速研判增加新的 UI 结果字段或尝试次数展示。
- 不改动完整 Review 摘要的取帧、模型和重试策略。

## Decisions

### 1. 摄像头级配置字段

在 `FastTriageConfig` 增加四个整数字段：

| 字段 | 默认值 | 范围 | 语义 |
|---|---:|---:|---|
| `retry_interval` | 60 | 10 到 3600 | 两次尝试之间的最小间隔，单位秒 |
| `max_attempts` | 5 | 1 到 20 | 单条 Review 的总尝试次数，包含首次；1 表示不重试 |
| `model_timeout` | 10 | 1 到 60 | 单次模型调用超时，单位秒 |
| `total_budget` | 16 | 5 到 120 | 单次尝试总预算，包含取帧和模型调用，单位秒 |

使用 `model_validator(mode="after")` 校验 `total_budget > model_timeout`。保留 `cooldown` 作为相机级新请求的冷却，保留 `notify` 作为通知开关。前端字段顺序加入 `retry_interval`、`max_attempts`、`model_timeout`、`total_budget`，数值字段由 Pydantic schema 自动渲染；帮助文案说明单位、`max_attempts` 包含首次、总预算包含取帧。

替代方案：把超时和重试写死为常量。这样无法按相机模型和网络状况调优，也不满足用户要求，因此不采用。

### 2. Review 级重试状态机

用以下状态替换 `_fast_triage_seen`：

- `_fast_triage_attempts: dict[str, int]`：每个 Review 已实际启动的尝试次数。
- `_fast_triage_scheduled: dict[str, threading.Timer]`：每个 Review 待触发的重试定时器。
- `_fast_triage_review_data: dict[str, dict]`：该 Review 最新的 `after` 数据。
- `_fast_triage_stopped: set[str]`：命中、不可用、达到上限或 Review 结束后的终止标记。
- `_fast_triage_inflight: dict[str, tuple[str, int]]`：camera 到 `(review_id, token)`。
- `_fast_triage_tokens: dict[str, int]`：review ID 到当前尝试 token。

`_maybe_start_fast_triage` 仍然在 `new`/`update` 时调用，但改为“观察并调度”：

1. 更新 `_fast_triage_review_data[review_id]`。
2. 如果 Review 已停止、已结束或尝试次数达到 `max_attempts`，直接返回。
3. 如果该相机已有在途请求，直接返回，不消耗尝试次数。
4. 如果已有定时器，直接返回，定时器触发时会读取最新数据。
5. 如果还没有任何尝试，立即尝试启动首次尝试；如果被 `cooldown` 阻止，按剩余冷却时间调度。
6. 如果已有尝试但没有定时器（例如上一次尝试刚结束且尚未调度），按 `retry_interval` 调度下一次。

选择 `threading.Timer` 而不是只依赖后续 `update`：安静的长时间 Review 可能长时间没有 update，只有定时器才能保证周期性重新研判。定时器为 daemon，Review 结束或命中时取消。

有效重试间隔取 `max(retry_interval, cooldown)`，避免定时器触发后又被冷却立即拒绝。若定时器触发时相机仍被其他 Review 的请求占用，则重新调度且不消耗尝试次数。

### 3. 尝试开始、结束与释放

`_start_fast_triage_attempt` 在锁内完成：

- 再次检查停止标记、Review 是否结束、尝试次数上限。
- 检查相机 inflight 和冷却。
- 递增 `_fast_triage_attempts[review_id]`，递增全局 sequence，生成 token。
- 设置 `_fast_triage_inflight[camera] = (review_id, token)`、`_fast_triage_tokens[review_id] = token`、`_fast_triage_last_start[camera] = now`。
- 在锁外启动 daemon 线程执行 `_run_fast_triage`。

`_run_fast_triage` 使用当前相机配置：

- `deadline = started + fast_config.total_budget`。
- 取帧仍使用 `FAST_TRIAGE_FRAME_WAIT = 4.0`、`FAST_TRIAGE_FRAME_POLL = 0.25`、`FAST_TRIAGE_MIN_FRAMES = 4`、`FAST_TRIAGE_MAX_FRAMES = 6`。
- `remaining = min(fast_config.model_timeout, deadline - now)`。
- 调用 `client.generate_fast_behavior_triage(..., remaining, debug_save)` 时传入 `enable_thinking=False` 和 `max_retries=0`。

释放必须带 token：

```python
def _release_fast_triage(self, camera: str, review_id: str, token: int) -> None:
    with self._fast_triage_lock:
        if self._fast_triage_inflight.get(camera) != (review_id, token):
            return
        self._fast_triage_inflight.pop(camera, None)
        self._fast_triage_tokens.pop(review_id, None)
    self._maybe_schedule_next_fast_triage(review_id)
```

`future.add_done_callback` 必须捕获本次 token。超时分支不立即释放，等 worker 真正退出后由 done callback 释放并调度下一次。这样旧 worker 不会清掉新尝试的 inflight。

### 4. 重试终止条件与结果覆盖

`_finish_fast_triage` 继续用 token 校验；只有当前 token 可以发布结果。成功后：

- `needs_review=true`：加入 `_fast_triage_stopped`，取消定时器，不再重试。
- `unavailable` / `no_descriptions_model`：加入 stopped，不再重试，因为没有模型时重试无意义。
- `timeout`、`failed`、`skipped`、成功但 `needs_review=false`：允许重试。
- 达到 `max_attempts`：加入 stopped，不再调度。
- Review 收到 `end`：取消定时器，加入 stopped，但允许已经在途的尝试完成并写入结果；不再启动新尝试。

最新结果覆盖 `data.fast_triage`，但 `UPDATE_REVIEW_FAST_TRIAGE` 的现有路径会与 Review 数据合并，保留 `metadata`、对象、区域等字段。webpush 现有的按 Review ID 去重逻辑保持不变，因此多次尝试最多产生一次通知。

### 5. 请求级 thinking 与 SDK 重试控制

`GenAIClient._send` 增加 `max_retries: int | None = None`，并把 `enable_thinking` 的默认值改为 `bool | None = None`：

- `None`：不显式覆盖 provider 的 `runtime_options`。
- `False`：显式关闭 thinking。
- `True`：显式开启 thinking。

`generate_fast_behavior_triage` 显式传 `enable_thinking=False` 和 `max_retries=0`。其他描述调用不传，由 provider 配置决定，保持现状。

OpenAI `_send`：

- 复制 `runtime_options`，取出并合并 `extra_body`。
- 仅当 `enable_thinking is not None` 时写入 `extra_body["enable_thinking"]`。
- 保留 `extra_body` 中的其他键和其他 runtime options。
- 当 `max_retries is not None` 时使用 `self.provider.with_options(max_retries=max_retries)` 发起请求，否则沿用现有 client。

llama.cpp 和 Ollama 在 `enable_thinking is None` 时按原来的 `False` 处理，避免默认行为变化；Gemini 继续忽略该参数。四个 provider 的 `_send` 签名都增加 `max_retries`，非 OpenAI provider 忽略。

替代方案：只在配置里给 `volce-desc` 设置 `extra_body.enable_thinking=false`。这会影响该 provider 的所有描述请求，不能表达“仅快速研判关闭 thinking”，也不满足用户要求，因此不采用。

### 6. 配置 UI 与本地化

`web/src/components/config-form/section-configs/review.ts` 的 `fieldOrder` 增加四个字段。`CameraReviewClassification.tsx` 继续负责区域多选和启用开关，数值字段由 schema 自动渲染。Pydantic 字段的 `title`/`description` 更新后运行 `python3 generate_config_translations.py` 生成配置翻译；`views/settings.json` 的 `cameraReview.fastTriage.*` 增加标签和帮助文案，并运行 `npm run i18n:extract`。不手改生成文件。

## Risks / Trade-offs

- [重试增加模型调用量] → 默认最多 5 次，命中即停；`retry_interval` 和 `cooldown` 双重限制。
- [旧 worker 不可取消，仍可能占用 executor] → 保持 inflight 直到 worker 真正退出；`max_workers=2` 不变；快速研判禁用 SDK 自动重试后占用时间显著缩短。
- [定时器在进程退出时遗留] → 使用 daemon 定时器；Review 结束和命中时取消；不依赖 join。
- [Review 期间配置变更] → 定时器触发时重新读取当前相机配置；关闭快速研判会停止新尝试。
- [OpenAI 官方接口不接受 `enable_thinking`] → 只有显式传入时才写入 `extra_body`；快速研判显式传入，其他调用不传。
- [测试依赖旧常量] → 更新测试，改用 `FastTriageConfig` 字段；保留取帧相关常量。
- [通知重复] → 继续使用现有按 Review ID 的 `fast_triage_notified` 去重。

## Migration Plan

1. 新增配置字段均有默认值，旧 YAML 不需要迁移。
2. 部署后通过配置 UI 或热加载应用；已启用快速研判的相机会自动获得默认重试行为。
3. 如需回滚行为而不回滚代码，可把 `max_attempts` 设为 `1`，或关闭 `fast_triage.enabled`。
4. 完整代码回滚时同时回滚配置字段；旧代码会忽略未知字段。

## Open Questions

无。
