#!/usr/bin/env bash
# 模拟 Docker 的 restart 策略：Frigate 退出后自动拉起。
# 本地没有 s6/systemd 守护，UI 里点“重启”只会把进程停掉，
# 用这个循环包一层，点重启后几秒就能自己回来。
set -u

P="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DELAY="${SUPERVISE_DELAY:-5}"

while true; do
  "$P/.devrun/up.sh"
  code=$?
  echo "[supervise] up.sh exit=$code at $(date '+%F %T'), restart in ${DELAY}s"
  sleep "$DELAY"
done
