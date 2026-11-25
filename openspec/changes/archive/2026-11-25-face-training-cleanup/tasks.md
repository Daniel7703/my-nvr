# Tasks

## 1. 留档与基线记录

- [x] 1.1 把 `debug/clips/faces/train/` 整体复制到 `/tmp/opencode/face-train-backup/`，用 `find /tmp/opencode/face-train-backup -type f | wc -l` 确认拷贝数量与原目录一致（实际 118 个，比规划时的 107 个多出重启后新写入的样本）
- [x] 1.2 记录清理前基线：`curl -s http://127.0.0.1:5000/api/faces` 保存输出（`/tmp/opencode/faces-baseline.json`），并统计 `debug/clips/faces/鹏哥/` 的文件数（实测 8 张，全部为 `鹏哥-<ts>.webp`）

## 2. 清理历史识别尝试样本

- [x] 2.1 删除 `debug/clips/faces/train/` 内的全部文件并保留目录，用 `ls -1 debug/clips/faces/train | wc -l` 确认结果为 0 且目录仍存在
- [x] 2.2 确认已注册人脸未受影响：`curl -s http://127.0.0.1:5000/api/faces` 返回 `鹏哥` 仍为 8 个文件、`train` 为 0 个

## 3. 清理参照集中的非本人照片

- [x] 3.1 用离线脚本重新计算「鹏哥」目录内两两余弦相似度（29 组），结果写入 `/tmp/opencode/face-outlier-check.txt`。实测目录内 8 张全部同源，余弦区间 0.782-0.919，**不存在** 0.11-0.14 的离群样本
- [x] 3.2 该离群照片（`鹏哥_1795587989.768762.webp`）在本轮之前的参照集重建中已被替换掉，`ls` 确认文件已不存在于目录内；无需再删除，剩余 8 张均为本人有效样本（规划时预期剩 7 张，实际因旧图已先行清除而保留 8 张有效样本）
- [x] 3.3 重启后对本人抓拍调用 `POST /api/faces/recognize`：`picked.jpg` → `{"face_name":"鹏哥","score":0.98}`，`reg-upload.jpg` → `{"face_name":"鹏哥","score":1.0}`，识别质量未下降

## 4. 阈值显式化

- [x] 4.1 在 `config/config.yml` 的全局 `face_recognition` 段追加 `recognition_threshold: 0.9`、`unknown_score: 0.8`、`save_attempts: 200`，并加注释说明这三项用于锁定当前判定口径，升级时需人工复核
- [x] 4.2 同步更新 `config/config.example.yml` 的对应段；两文件的注释文案不同（示例配置更精简），用 YAML 解析后比对字典确认 `face_recognition` 段内容完全一致
- [x] 4.3 `python3 -c "import yaml;..."` 两个文件均可解析，`grep -n` 确认三行都落在全局段内（config.yml 193-196 行）

## 5. 重启与集成验证

- [x] 5.1 重启后端（`kill` 5001 端口进程，supervisor 约 5 秒拉起，55 秒后端口全恢复）后确认 17:35 起的日志中 `Fatal Python error` 计数为 0，且出现 `Loaded arcface model on OpenVINO GPU`
- [x] 5.2 用管理员 cookie 请求 `GET /api/config`，`face_recognition` 返回 `recognition_threshold=0.9`、`unknown_score=0.8`、`save_attempts=200`，相机级 `min_area` 仍为 5000
- [x] 5.3 重启后 `debug/clips/faces/train/` 立即写入 6 个新样本，标签全部为 `鹏哥-0.94` / `鹏哥-0.96`，无 `unknown-*`
- [x] 5.4 运行 `openspec validate face-training-cleanup --strict` 确认零警告

## Workflow follow-up

- 运行 `/opsx-verify-change` 校验实现与工件一致
- 运行 `/opsx-archive-change` 归档本 change
