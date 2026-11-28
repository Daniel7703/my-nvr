# Design: dev-harness-spec-hygiene

## Context

`.devrun` 已经提供完整的本地开发链路：用户命名空间、chroot、临时根文件系统、网关、VOD 兼容层、go2rtc、USB 摄像头和进程监督。README 记录了端口、账号、摄像头来源和已知限制。但 OpenSpec 中 `dev-harness` 显示 0 条要求，`openspec/specs/dev-harness/` 下没有 `spec.md`，因此这套环境没有可验证的规格。

本次变更只补齐规格，不改变 `.devrun` 的运行方式。规格描述当前可观察行为，作为后续修改和回归检查的契约。

## Goals / Non-Goals

**Goals:**

- 为 `dev-harness` 建立可验证的能力规格。
- 覆盖无 root 启动、端口与鉴权模式、摄像头来源和生命周期。
- 让 `openspec validate --specs` 能覆盖该能力。

**Non-Goals:**

- 不重构 `.devrun` 脚本或网关。
- 不改变端口、账号、摄像头配置或鉴权行为。
- 不把 README 的全部已知限制转成规格要求。

## Decisions

### 1. 只记录稳定且可观察的行为

规格聚焦四类稳定行为：

- 用户命名空间和 chroot 启动，不要求 root 或 Docker。
- 内部与对外网关端口，以及前端代理模式。
- `demo`、`cam2`、`webcam` 三路来源和设备绑定规则。
- 启动、监督重启和停止清理。

不把具体临时目录名、内部实现细节或易变的模型缓存路径写成要求。

### 2. 端口用职责描述，不锁定具体数字

规格要求“内部端口免登录、对外端口强制鉴权”，不把 5000/8971 写成规范值。具体数字保留在 README，作为当前实现说明。这样可以调整端口而不破坏规格。

### 3. README 与脚本是核对来源

实现阶段按以下顺序核对：

1. 阅读 `.devrun/README.md` 的启动、端口、摄像头和停止章节。
2. 对照 `up.sh`、`supervise.sh`、`dev-frontend.sh` 的实际参数与行为。
3. 若文档与脚本不一致，以脚本的实际行为为准，并更新 README 说明；不改变脚本行为。

### 4. 归档时创建主规格

本变更的 delta spec 使用 `## Purpose` 和 ADDED requirements。归档时按现有同步流程创建 `openspec/specs/dev-harness/spec.md`，替换当前 0 要求的空条目。验证使用 `openspec validate dev-harness-spec-hygiene --strict` 和归档后的 `openspec validate --specs`。

## Risks / Trade-offs

- **规格过度约束开发脚本**：只写稳定行为，端口和临时路径不进入规范值，降低后续调整成本。
- **文档与实现漂移**：任务要求逐项核对 README 和脚本；发现差异时更新文档，不静默修改行为。
- **能力边界模糊**：`dev-harness` 只描述本地开发环境，不覆盖生产 Docker 镜像或部署流程。

## Migration Plan

无运行时迁移。规格随变更归档进入主 specs。若后续决定移除本地开发环境，可另开变更删除该能力。

## Open Questions

无。
