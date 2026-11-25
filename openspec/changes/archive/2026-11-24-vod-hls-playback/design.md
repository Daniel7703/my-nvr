# Design

## Context

后端 `/vod/*` 已经实现 nginx-vod 的 mapped 协议：返回 `sequences[].clips[]`（含 `path`、`clipFrom`、`keyFrameDurations`）与 `durations[]`（毫秒）。生产环境由 nginx-vod 读这份 JSON 切片；本地网关对 `/vod/*` 返回 501。

实测结论（宿主 ffmpeg 8.0.1）：

- concat demuxer 输入 `file`+`inpoint`+`outpoint`，`-c copy -f hls -hls_segment_type fmp4` 可用
- 90 秒窗口（5 个片段）生成耗时 0.073 秒；1193 秒窗口（64 个片段）0.397 秒
- 切点只能落在关键帧，分片时长会大于请求的 `hls_time`，播放器可接受
- 元数据里的 `path` 是沙箱内绝对路径 `/media/frigate/...`，网关在宿主运行，需要映射到项目的 `debug/`
- 元数据可能引用已被删除的文件；ffmpeg 对此的报错会误导性地指向 concat 列表本身

## Goals / Non-Goals

**Goals:**

- 三类播放器（事件回放、录像回放、导出预览）在本地可用
- 生成过程对请求是同步可见的，无需预先转码整个录像库
- 磁盘占用有界

**Non-Goals:**

- 不重新实现 nginx-vod 的 `cache`/`consistentSequenceMediaInfo` 等高级语义
- 不做转码、不做多码率自适应，统一 `-c copy`
- 不支持实时流（`/live/*` 已由 go2rtc 承担）

## Decisions

### D1：网关内用子进程调用 ffmpeg，而不是独立 sidecar

复用现有路由与鉴权，避免再多一个进程与端口；ffmpeg 以 `spawn` 方式调用，失败不影响 Node 主循环。sidecar 方案能直接 import 后端逻辑，但会引入跨语言进程管理与部署成本，收益不足。

替代方案：预生成 HLS（录制落盘时切片）。会与 retention、导出逻辑冲突，且写入路径改动风险高。

### D2：缓存键为规范化后的 vod 路径（含时间参数）

同一时间窗在播放器 seek 时会重复请求，缓存是必要优化。键取路径与 query 的规范化结果（去除非语义参数），值是一目录的分片集合。目录名用键的哈希，避免非法字符。

### D3：缺失片段按 stat 过滤，全缺失返回 404

生成前逐片段检查存在性；存在部分缺失时继续生成，只有全部缺失才报错。这与 nginx-vod 的行为差异是"更能用"，但会掩盖数据不一致，因此在返回头或日志中记录被跳过的片段数。

### D4：m3u8 内 URI 改写为带原始 query 的绝对路径

`hls_segment_filename` 与播放列表由 ffmpeg 生成后，读入文本改写：分片与 `#EXT-X-MAP` 的 URI 追加原始 query。`hls_list_size 0` 保证单文件播放列表，便于重写。`master.m3u8` 若无多码率，则直接返回媒体列表内容。

### D5：路径映射通过环境变量注入

`GATEWAY_MEDIA_ROOT` 指到宿主的 `debug/` 目录，生成 concat 列表时把 `/media/frigate` 前缀替换为该值。不把映射写死在代码里，保持与端口配置同样的可配置性。

### D6：单飞（single-flight）合并同键并发请求

同一键的并发请求共享一次 ffmpeg 生成，其余等待完成后读缓存。避免播放器快速 seek 造成 ffmpeg 进程风暴。

### D7：缓存容量与 TTL 双约束

默认 TTL 30 分钟、容量上限 2 GiB，超出按最近最少使用淘汰。生成目录先写临时目录再原子重命名，避免半成品被读到。

## Risks / Trade-offs

- [大时间窗生成慢或占用磁盘] → 对单次请求的窗口长度设上限，超出时截断并记录日志；配合 TTL 与容量上限
- [磁盘满导致生成失败] → 生成前检查剩余空间，不足时先淘汰缓存再重试一次
- [分片时长不均匀导致播放器卡顿] → 与 nginx-vod 行为一致，属已知特性；必要时把 `hls_time` 提到 10 秒以上减少分片数
- [陈旧元数据指向已删文件] → D3 容错；同时把"清理 demo 库陈旧 recording 行"列为实施任务
- [并发 seek 造成 CPU 抖动] → D6 单飞 + 最多同时 2 个 ffmpeg 任务的并发闸门

## Migration Plan

1. 先实现 `/vod/*`，把 501 改为真实处理器，保留 501 作为"未启用"开关
2. 验证三类播放器后再修 `/api/vod/*` 的缓存语义
3. 回滚：设置 `GATEWAY_VOD=off` 回到 501
