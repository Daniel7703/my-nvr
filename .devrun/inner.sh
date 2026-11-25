#!/usr/bin/env bash
# 在迷你根文件系统内部执行的启动逻辑（由 up.sh chroot 调用）
set -u

cd /opt/frigate
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export PYTHONUNBUFFERED=1
export PYTHONDONTWRITEBYTECODE=1
export GO2RTC_ALLOW_ARBITRARY_EXEC=true
# huggingface.co 在本地网络不可达，模型下载走镜像；不改代码里默认的 HF 地址
export HF_ENDPOINT="${HF_ENDPOINT:-https://hf-mirror.com}"
LOGS=/opt/frigate/.devrun/logs

if [ "${1:-up}" = "shell" ]; then
  exec /bin/bash -i
fi

if [ "${1:-up}" = "validate" ]; then
  exec .venv/bin/python -m frigate --validate-config
fi

mkdir -p /tmp/cache "$LOGS"

if [ -x /opt/frigate/.devrun/bin/go2rtc ]; then
  echo "[devrun] start go2rtc"
  /opt/frigate/.devrun/bin/go2rtc -config=/opt/frigate/.devrun/go2rtc.yaml \
    >"$LOGS/go2rtc.log" 2>&1 &
  echo "[devrun] go2rtc pid=$!"
else
  echo "[devrun] go2rtc not found, live view will not work"
fi

echo "[devrun] start frigate backend"
.venv/bin/python -m frigate >"$LOGS/frigate.log" 2>&1 &
FRIGATE_PID=$!
echo "[devrun] frigate pid=$FRIGATE_PID (log: $LOGS/frigate.log)"

cleanup() {
  kill "$FRIGATE_PID" 2>/dev/null || true
  pkill -f "devrun/bin/go2rtc" 2>/dev/null || true
  wait "$FRIGATE_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

wait "$FRIGATE_PID"
