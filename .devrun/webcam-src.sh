#!/usr/bin/env bash
# go2rtc 的 exec 源：把 V4L2 摄像头转成 h264 RTSP
# 输入侧参数由 up.sh 依据 WEBCAM_DEV 写入 webcam-args，输出侧参数固定
# 用法: webcam-src.sh <rtsp-output-url>
set -u

OUT="${1:-}"
if [ -z "$OUT" ]; then
  echo "usage: webcam-src.sh <rtsp-output-url>" >&2
  exit 1
fi

ARGS_FILE=/opt/frigate/.devrun/webcam-args
if [ ! -s "$ARGS_FILE" ]; then
  echo "缺少 $ARGS_FILE，无法确定摄像头输入参数" >&2
  exit 1
fi

if [ ! -e /dev/video0 ]; then
  echo "沙箱内没有 /dev/video0，检查 up.sh 的 WEBCAM_DEV 是否指向存在的设备" >&2
  exit 1
fi

# shellcheck disable=SC2046
exec ffmpeg -hide_banner -loglevel error $(cat "$ARGS_FILE") \
  -c:v libx264 -preset veryfast -tune zerolatency -g 30 \
  -pix_fmt yuv420p -an -f rtsp "$OUT"
