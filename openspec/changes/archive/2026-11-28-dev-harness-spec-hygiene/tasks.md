# Tasks: dev-harness-spec-hygiene

## 1. 核对现有行为

- [x] 1.1 对照 `dev-harness` delta spec 逐项核对 `.devrun/README.md` 的启动、端口、摄像头和停止说明
- [x] 1.2 对照 `up.sh`、`supervise.sh`、`dev-frontend.sh`，确认用户命名空间、绑定挂载、端口模式和监督行为与规格一致
- [x] 1.3 发现文档与脚本不一致时，以脚本实际行为为准更新 README，不改变运行时行为
- [x] 1.4 确认本次变更不修改 `.devrun` 脚本、应用代码或配置结构

## 2. 规格与验证

- [x] 2.1 确认 `openspec/changes/dev-harness-spec-hygiene/specs/dev-harness/spec.md` 覆盖四类行为且每个要求至少有一个场景
- [x] 2.2 运行 `openspec validate dev-harness-spec-hygiene --strict`
- [x] 2.3 检查 `git diff --stat`，确认改动仅涉及规格与必要的 README 说明
- [x] 2.4 归档后运行 `openspec validate --specs`，确认 `dev-harness` 不再是 0 requirements
