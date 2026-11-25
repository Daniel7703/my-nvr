#!/usr/bin/env bash
# 启动前端 dev server，并把 API 代理指向选定的网关端口。
#   GATEWAY_AUTH_MODE=external （默认）-> localhost:8971，需要登录
#   GATEWAY_AUTH_MODE=internal          -> localhost:5000，免登录
set -euo pipefail

MODE="${GATEWAY_AUTH_MODE:-external}"

case "$MODE" in
  external) TARGET_PORT="${GATEWAY_EXTERNAL_PORT:-8971}" ;;
  internal) TARGET_PORT="${GATEWAY_INTERNAL_PORT:-5000}" ;;
  *)
    echo "[devrun] GATEWAY_AUTH_MODE 只能是 external 或 internal，收到: $MODE" >&2
    exit 1
    ;;
esac

cd "$(dirname "${BASH_SOURCE[0]}")/../web"
echo "[devrun] vite 5173 -> localhost:${TARGET_PORT} (mode=${MODE})"
PROXY_HOST="localhost:${TARGET_PORT}" exec npx vite --host
