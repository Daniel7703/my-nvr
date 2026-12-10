# chat-camera-tuning Specification

## Purpose

定义聊天智能体调试与优化摄像头的完整闭环：按白名单读取配置、采样健康指标、在内存中试参并自动回滚、生成可审阅的配置补丁，以及由管理员确认后备份并落盘。目标是让模型能基于观测数据调参，同时把不可逆的写盘动作留给人工确认。

## Requirements

### Requirement: 白名单配置读取

系统 SHALL 提供只读工具 `get_camera_config`，接受摄像头名与可选的配置分区。返回内容 MUST 只包含调参白名单内的路径：`motion.threshold`、`motion.contour_area`、`motion.improve_contrast`、`detect.fps`、`detect.width`、`detect.height`、`objects.filters.<label>.threshold/min_area/max_area/min_score`、`review.alerts.cutoff_time`、`review.detections.cutoff_time`。工具 MUST 按 run 允许的摄像头集合过滤，MUST NOT 返回凭据、ffmpeg、onvif、record、live、zones、masks 或任意未列入白名单的字段。

#### Scenario: 读取白名单字段

- **WHEN** 有权限的用户请求某摄像头的配置
- **THEN** 返回白名单路径的当前值与可调范围，不包含凭据或结构性分区

#### Scenario: 摄像头越权

- **WHEN** 请求不在 run 允许集合内的摄像头
- **THEN** 返回拒绝结果，不泄露该摄像头配置

#### Scenario: 非白名单分区

- **WHEN** 请求 `ffmpeg`、`onvif` 或 `zones` 分区
- **THEN** 返回可读错误并列出允许的分区

### Requirement: 摄像头健康观测

系统 SHALL 提供只读工具 `get_camera_health`，接受摄像头名与观测窗口（分钟，默认 15，范围 1 到 1440）。返回 MUST 包含 `camera_fps`、`process_fps`、`skipped_pct`、`dropped_pct`、`detection_fps`、`connection_quality`、`reconnects_last_hour`、`stalls_last_hour`、检测器推理耗时，以及窗口内 review 数量。数据 MUST 来自现有 `/stats`、`/stats/history` 与 review 数据，MUST NOT 为观测启动新的后台采样线程；历史不足时 MUST 返回当前快照并标注数据不足。

#### Scenario: 返回窗口指标

- **WHEN** 模型在试参后请求 15 分钟窗口
- **THEN** 返回窗口内的 fps、丢帧、跳过帧、检测帧率、连接质量与 review 数量

#### Scenario: 历史不足

- **WHEN** 请求的窗口超过可用历史
- **THEN** 返回当前快照并标注历史不足，不报错

#### Scenario: 无效窗口

- **WHEN** 窗口小于 1 或大于 1440
- **THEN** 返回参数错误，不读取数据

### Requirement: 内存试参生命周期

系统 SHALL 提供写工具 `apply_camera_trial`，接受摄像头名与变更集合。调用 MUST 要求 admin 角色，变更 MUST 全部落在白名单内并满足每字段上下界。工具 MUST 先记录当前生效值为基线，再通过 `skip_save` 的内存配置路径应用变更，MUST NOT 写入 `config.yml`。成功时 MUST 返回 `trial_id`、基线、已应用值与过期时间。同一摄像头在同一 run 中已有活跃试参时 MUST 拒绝新的试参，要求先结束。试参最长存活时间默认 30 分钟，可配置。

#### Scenario: 应用试参

- **WHEN** 管理员提交合法的 `motion.threshold` 变更
- **THEN** 内存配置立即生效，返回 trial_id、基线与过期时间，`config.yml` 不变

#### Scenario: 非白名单变更

- **WHEN** 变更包含 `zones`、`masks` 或 `ffmpeg`
- **THEN** 请求被拒绝并指出不允许的路径

#### Scenario: 超出上下界

- **WHEN** `detect.fps` 超出 1 到 10 或 `motion.threshold` 超出 1 到 255
- **THEN** 请求被拒绝，内存配置不变

#### Scenario: 同一摄像头重复试参

- **WHEN** 同一 run 内该摄像头已有活跃试参
- **THEN** 新请求被拒绝并返回现有 trial_id

### Requirement: 结束试参与自动回滚

系统 SHALL 提供写工具 `end_camera_trial`，接受 `trial_id` 与决策 `keep` 或 `discard`。`discard` MUST 把该摄像头恢复到试参基线；`keep` MUST 保留内存中的试参值供生成补丁，但 MUST NOT 落盘。试参在 run 终止、超过最长存活时间或服务重启时 MUST 自动回滚或失效，MUST NOT 留下未登记的持久化变更。无效或已结束的 trial_id MUST 返回可读错误。

#### Scenario: 丢弃试参

- **WHEN** 模型选择 `discard`
- **THEN** 摄像头配置恢复到基线，后续读取看到原值

#### Scenario: 保留试参

- **WHEN** 模型选择 `keep`
- **THEN** 内存值保留用于生成补丁，`config.yml` 仍不变

#### Scenario: run 终止

- **WHEN** run 在试参仍活跃时结束
- **THEN** 系统自动回滚该 run 的所有试参

#### Scenario: 试参过期

- **WHEN** 试参超过最长存活时间
- **THEN** 下一次相关调用或清理时回滚，并返回过期错误

### Requirement: 配置补丁产物

系统 SHALL 提供写工具 `create_config_patch`，接受摄像头、变更集合、理由与观测摘要。工具 MUST 要求 admin 角色与活跃的会话上下文，校验变更在白名单内，计算每个字段的变更前后值，并把补丁登记为产物。产物 kind MUST 为 `yaml`，预览 MUST 包含 `category: config_patch`、摄像头、变更列表、基线、观测指标、`requires_restart` 与状态 `pending`。创建补丁 MUST NOT 修改 `config.yml`。没有会话上下文时 MUST 返回错误。

#### Scenario: 生成补丁

- **WHEN** 管理员在试参后要求生成补丁
- **THEN** 返回产物 id，聊天中显示链接条，面板展示变更前后值与理由

#### Scenario: 无会话上下文

- **WHEN** 工具在没有会话的 MCP 调用中创建补丁
- **THEN** 返回错误，不写文件也不登记产物

#### Scenario: 补丁含非白名单字段

- **WHEN** 变更集合包含 `record` 或 `live`
- **THEN** 创建失败并指出不允许的路径

### Requirement: 补丁应用与配置备份

系统 SHALL 提供 `POST /camera_tuning/patches/{artifact_id}/apply`。调用 MUST 要求 admin 角色与产物所属会话的访问权，并复核摄像头范围。应用前 MUST 校验当前配置仍等于补丁记录的变更前值；不一致时 MUST 返回 409 且不写配置。校验通过后 MUST 先把 `config.yml` 备份为带时间戳的文件并保留最近 5 份，再走 `apply_config_set` 的校验、原子替换与失败回滚。成功后 MUST 标记产物已应用并记录应用时间与备份路径；失败时 MUST NOT 留下部分配置，备份保留。已应用的补丁重复提交 MUST 返回冲突。

#### Scenario: 成功应用

- **WHEN** 管理员应用一个未漂移的补丁
- **THEN** 配置落盘并热应用，产物标记为已应用，备份文件存在

#### Scenario: 配置漂移

- **WHEN** 当前值与补丁记录的变更前值不一致
- **THEN** 返回 409，配置不变，产物仍为 pending

#### Scenario: 校验失败

- **WHEN** 补丁值无法通过 `FrigateConfig` 校验
- **THEN** 配置保持原样，返回可读错误，备份保留

#### Scenario: 重复应用

- **WHEN** 对已应用的补丁再次提交
- **THEN** 返回冲突，不重复写配置

### Requirement: 重启要求标注

每个补丁 MUST 标注字段级与整体 `requires_restart`。标注 MUST 来自当前代码中该配置分区与字段的热应用映射；需要重启的字段 MUST 在面板中明确提示，不需要重启的字段 MUST 标注为可热应用。系统 MUST NOT 把需要重启的变更描述为立即生效。

#### Scenario: 热应用字段

- **WHEN** 补丁只包含 motion 或 objects 的可热应用字段
- **THEN** 补丁标注整体不需要重启

#### Scenario: 需要重启的字段

- **WHEN** 补丁包含需要重启的 detect 维度字段
- **THEN** 补丁标注需要重启，面板显示提示

### Requirement: 实时开关工具修正

`set_camera_state` 的工具枚举 MUST 与 dispatcher 的实时设置键一致，录像开关 MUST 使用 `recordings` 而不是 `record`。工具 MUST NOT 宣称支持 `motion_mask`、`object_mask` 或 `zone` 子命令；收到这些功能时 MUST 返回可读错误并说明调参工具不支持结构性分区。修正 MUST NOT 改变现有受支持功能的行为。

#### Scenario: 录像开关

- **WHEN** 模型调用 `set_camera_state` 关闭录像
- **THEN** dispatcher 收到 `recordings` 并成功切换

#### Scenario: 结构性功能被拒绝

- **WHEN** 模型请求 `motion_mask`
- **THEN** 返回可读错误，不修改任何掩码

### Requirement: 摄像头调参 skill

仓库 SHALL 内置 `skills/camera-tuning/SKILL.md`，front matter 含 `name` 与 `description`，正文描述「读配置 → 采基线 → 试参 → 采样 → 生成补丁」的流程、白名单、上下界、试参回滚与人工应用规则。该 skill MUST 能被现有发现逻辑加载，MUST NOT 要求额外执行权限。

#### Scenario: skill 可发现

- **WHEN** 运行现有 skill 发现
- **THEN** `camera-tuning` 出现在结果中，且 front matter 合法

#### Scenario: 只读实例加载

- **WHEN** 只读 run 加载该 skill
- **THEN** 正文可读，且没有获得写文件或命令执行工具
