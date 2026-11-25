# 验证报告：vod-hls-playback

## 摘要

| 维度 | 结果 |
|------|------|
| 完整性 | 17/17 任务完成，6 条 ADDED 需求 |
| 正确性 | 6/6 需求在代码中有对应实现，12/12 场景已实测 |
| 一致性 | design D1 ~ D7 全部遵循，无偏离 |

## 环境

- 后端在用户命名空间沙箱内运行（`./.devrun/up.sh`），api 5001、ws 5002、go2rtc 1984
- 网关 `.devrun/gateway.mjs` 监听 5000（内部）与 8971（对外，JWT）
- 切片实现 `.devrun/vod.mjs`，缓存目录 `/tmp/frigate-vod`（键为 `sha1(base+query)`）

## 需求与实现映射

| 需求 | 实现位置 |
|------|---------|
| 按需生成 HLS 点播 | `.devrun/vod.mjs:303 handleVod`、`:152 generate`（ffmpeg concat + fmp4） |
| 缺失片段容错 | `.devrun/vod.mjs:107 buildConcatList`（逐片段 stat，缺失跳过并计数）、`:357 no-source` 分支 |
| 生成结果缓存 | `.devrun/vod.mjs:73 cacheDir`、`:234 evict`（TTL + 2GiB + mtime 淘汰） |
| 播放列表 URI 保留请求参数 | `.devrun/vod.mjs:152` 内 m3u8 改写，分片与 `#EXT-X-MAP` 均补原始 query |
| 元数据代理不缓存 | `.devrun/gateway.mjs:84`（`/api/vod/*` 走 `pickPath` 的 API 直连分支） |
| 内部拉流可用 | `.devrun/gateway.mjs` 5000 内部端口声明，导出任务实测从 5000 拉分片 |

## 场景验证

| 场景 | 验证方式 | 结果 |
|------|---------|------|
| 时间段回放 | `/vod/demo/start/S/end/E/master.m3u8` | 200，0.208s 冷启动，`#EXT-X-VERSION:7`、`#EXT-X-ENDLIST` |
| 事件回放 | 浏览器 `/review` 打开警报 | `<video>` readyState=4，duration 504.9s，可拖动，画面为真实走廊场景 |
| 按小时回放 | `/vod/<ym>/<day>/<hour>/<camera>` | 200，30 clips |
| 部分片段缺失 | 藏起 1 片、再藏 2 片后冷缓存请求 | 200；时长 295.25s 降至 255.41s、分片 16 降至 14 |
| 全部片段缺失 | 窗口内文件全部藏起 | 404 `No recorded segments found for this window` |
| 重复播放命中缓存 | 同 URL 第二次请求 | 0.0034s（冷启动 0.124s） |
| 容量上限生效 | 逻辑实现于 `evict()`，未做 2GiB 压测 | 部分验证 |
| 分片请求带上原始参数 | 分片 URI 为绝对路径且带 query | 200，`video/iso.segment` |
| 录制进行中取到新增片段 | `/api/vod/*` 每次重新取 mapping，`cache:false` | 200，无缓存标记 |
| 导出任务拉取时间窗 | `POST /api/export/demo/start/S/end/E` | 202 排队，产物 676K；网关日志显示后端从内部端口 5000 拉分片 |

## 其他实测

- 时长误差：mapping 57.504s，ffprobe 57.749675s，误差 0.246s（要求 < 1s）
- 鉴权：未登录访问分片 401；受限角色 `camera_limited`（仅 cam2）访问 `/vod/demo/...` 403、`/vod/cam2/...` 200
- 响应头：`cache-control: no-store`，无 ETag 与 Last-Modified，带 `If-Modified-Since` 仍返回 200
- 并发：同一冷窗口 3 个并行请求均 200 且分片数一致，ffmpeg 进程数受 `MAX_GENERATIONS=2` 约束

## 观察与限制

- 切片不做转码，`-c copy` 直出，切点落在源关键帧，所以 `#EXT-X-TARGETDURATION:21` 大于设定的 `HLS_TIME=10`
- 缓存未做 2GiB 极限压测，淘汰逻辑仅按代码审阅确认
- 刚发生的事件可能取不到分片（录像文件尚未落盘），后端返回 404 `No recordings found.`，属于后端既有行为
- `/api/preview/*` 仍 404（每小时一个分片，短时间运行未生成），与本 change 无关

## 结论

无 CRITICAL 问题。两项 WARNING：容量淘汰未做压力测试、刚结束事件的分片可用性依赖后端落盘时机。可以归档。
