## Why

`openspec list --specs` 仍列出 `dev-harness`，但它有 0 条要求，`openspec/specs/dev-harness/` 下也没有 `spec.md`。本地无 root 开发环境已经存在并承担实际职责，却没有可验证的规格，后续修改缺少约束。

## What Changes

- 为 `dev-harness` 补齐规格，记录用户命名空间、chroot、端口与鉴权模式、摄像头来源和进程生命周期等现有行为。
- 让规格与 `.devrun/README.md` 及启动脚本保持一致，并纳入 `openspec validate --specs`。
- 不改变 `.devrun` 的运行方式。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `dev-harness`: 补齐缺失的能力规格，覆盖本地无 root 运行、端口与鉴权、摄像头来源和生命周期。

## Impact

- `openspec/specs/dev-harness/spec.md`
- `.devrun/README.md`（仅用于核对，不要求改动）
- `.devrun/up.sh`、`.devrun/supervise.sh`、`.devrun/dev-frontend.sh`、`.devrun/gateway.mjs`（仅核对现有行为）
- 不涉及应用代码、配置结构或运行时行为
