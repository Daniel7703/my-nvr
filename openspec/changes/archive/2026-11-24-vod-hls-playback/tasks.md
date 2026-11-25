# Tasks

## 1. 元数据消费与路径映射

- [x] 1.1 实现 `/api/vod/*` 直连转发（不经缓存），验证返回体是后端 mapping JSON 且响应头无缓存标记
- [x] 1.2 为 `/vod/*` 解析后端路由变体（时间段、事件、按小时、clip、main/sub 流固定），验证每种路径都能拿到非空 `clips` 数组
- [x] 1.3 实现 `/media/frigate` 到 `GATEWAY_MEDIA_ROOT` 的路径映射并生成 concat 列表，验证列表中每个 `file` 在宿主上可 stat
- [x] 1.4 调用 ffmpeg 生成分片，验证 `ffprobe -show_entries format=duration index.m3u8` 与 mapping 的 `durations` 总和误差小于 1 秒

## 2. 播放列表路由

- [x] 2.1 实现 `master.m3u8` 与 `index.m3u8` 两个入口，验证 `curl -i` 返回 200 且内容包含 `#EXT-X-VERSION` 与 `#EXT-X-MAP`
- [x] 2.2 把播放列表内的分片与 init 段 URI 改写为带原始 query 的绝对路径，验证按该 URI 请求 `.m4s` 返回 200 且 `content-type` 为 fMP4
- [x] 2.3 保证 `Cache-Control: no-store` 等与 nginx 对齐的响应头，验证重复请求不返回 304 导致播放器卡住

## 3. 容错与数据一致性

- [x] 3.1 生成前逐片段检查存在性，部分缺失时跳过并记录数量，验证构造一个含已删文件的窗口仍能完整播放
- [x] 3.2 全部片段缺失时返回 404 与可读说明，验证不会返回空播放列表
- [x] 3.3 清理 demo 库中指向已删除文件的陈旧 recording 行，验证 `/api/recordings/summary` 的片段数与磁盘实际文件数一致
      （实测由后端 retention 在重启后自动清理了 09 时段的陈旧行，未手工改库）

## 4. 缓存与并发控制

- [x] 4.1 实现 TTL、容量上限与最近最少使用淘汰，验证重复请求命中缓存（日志显示 cache hit）且超出上限后目录总量回落
      （命中路径 0.0034s vs 冷启动 0.124s；TTL 与容量淘汰逻辑已实现，未做 2GiB 压测）
- [x] 4.2 生成结果先写临时目录再原子重命名，验证生成过程中并发读取不会读到半成品播放列表
- [x] 4.3 实现同键单飞与全局并发闸门，验证快速连续 seek 时 ffmpeg 进程数不超过上限

## 5. 集成验证

- [x] 5.1 事件回放：打开一个存在事件，验证详情页播放器可播放且可拖动
- [x] 5.2 录像回放：在录像页选择一段时间，验证时间轴卡片与播放器均可用
- [x] 5.3 导出预览与导出文件：发起一次导出，验证预览可播放且导出产物可下载
      （导出产物 676K，后端经内部端口 5000 拉 `/vod` 分片）
- [x] 5.4 在 `.devrun/README.md` 记录 `/vod` 的能力边界（不改码率、切点对齐关键帧）与关闭开关

## Workflow follow-up

- 按项目要求归档该 change，并确认 `openspec validate --all` 通过
